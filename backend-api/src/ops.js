// Întreținere: anunțul erorilor pe email, backup-ul bazei de date și ștergerea datelor vechi (păstrare limitată).
import { pool } from './db.js';
import { config } from './config.js';
import { sendMail, layout, esc, mailEnabled } from './mailer.js';
import { getSettings, alertRecipients } from './settings.js';

/* ------------------------------------------------ Erori ------------------------------------------------ */

const sentAt = new Map(); // aceeași eroare: cel mult un email pe oră
let sentToday = { day: '', n: 0 }; // și cel mult 20 de emailuri pe zi

/** Cine primește erorile: dezvoltatorii activi, altfel destinatarii alertelor (administratorii). */
async function errorRecipients() {
    const [rows] = await pool.query("SELECT email FROM users WHERE role = 'developer' AND active = 1 AND email IS NOT NULL AND email <> ''");
    return rows.length ? rows.map((r) => r.email) : alertRecipients();
}

/** Scrie eroarea în log și, dacă e nouă, o trimite pe email (fără date ale clienților: doar mesajul și locul). */
export async function reportError(err, where = '') {
    const message = String(err?.message || err || 'Unknown error').slice(0, 300);
    console.error(`[inventory] Eroare${where ? ` (${where})` : ''}:`, err);
    if (!mailEnabled) return;
    const key = `${where}|${err?.code || ''}|${message}`;
    const now = Date.now();
    if (now - (sentAt.get(key) || 0) < 3600_000) return;
    const day = new Date().toISOString().slice(0, 10);
    if (sentToday.day !== day) sentToday = { day, n: 0 };
    if (sentToday.n >= 20) return;
    sentAt.set(key, now);
    sentToday.n += 1;
    try {
        const to = await errorRecipients();
        if (!to.length) return;
        const stack = String(err?.stack || '').split('\n').slice(0, 6).join('\n');
        await sendMail({
            to,
            subject: `RELOQ Inventory error: ${message.slice(0, 80)}`,
            html: layout({
                title: 'Something went wrong in RELOQ Inventory',
                intro: `<strong>${esc(message)}</strong>${where ? `<br>Where: ${esc(where)}` : ''}${err?.code ? `<br>Code: ${esc(err.code)}` : ''}<br>When: ${esc(new Date().toUTCString())}`,
                footer: `<pre style="white-space:pre-wrap;font-size:11px;color:#6b7280">${esc(stack)}</pre>The same error is emailed at most once an hour. Full details are in Hostinger → Node.js → Logs.`
            }),
            text: `${message}\n${where}\n${stack}`
        });
    } catch {
        // emailul nu a plecat: eroarea e oricum în log
    }
}

/** Erorile care nu trec prin Express (promisiuni uitate, excepții în timere). */
export function watchProcessErrors() {
    process.on('unhandledRejection', (reason) => reportError(reason instanceof Error ? reason : new Error(String(reason)), 'unhandled promise'));
    process.on('uncaughtException', (err) => {
        reportError(err, 'uncaught exception').finally(() => setTimeout(() => process.exit(1), 1000));
    });
}

/* ------------------------------------------------ Backup ------------------------------------------------ */

const sqlValue = (v) => {
    if (v === null || v === undefined) return 'NULL';
    if (Buffer.isBuffer(v)) return v.length ? `0x${v.toString('hex')}` : "''";
    if (v instanceof Date) return `'${v.toISOString().slice(0, 19).replace('T', ' ')}'`;
    if (typeof v === 'number' || typeof v === 'bigint') return String(v);
    if (typeof v === 'boolean') return v ? '1' : '0';
    return `'${String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\0/g, '\\0')}'`;
};

/**
 * Backup complet ca fișier .sql (structura + datele, inclusiv pozele și semnăturile), scris pe bucăți în `out`.
 * Se poate importa în phpMyAdmin (Import) într-o bază de date goală.
 */
export async function writeBackup(out) {
    const conn = await pool.getConnection();
    try {
        await conn.query("SET time_zone = '+00:00'");
        const [tables] = await conn.query('SHOW FULL TABLES WHERE Table_type = "BASE TABLE"');
        const names = tables.map((t) => Object.values(t)[0]);
        out.write(`-- RELOQ Inventory backup\n-- Created ${new Date().toISOString()}\n-- Tables: ${names.length}\n\nSET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS = 0;\nSET time_zone = '+00:00';\n\n`);
        for (const name of names) {
            const [[create]] = await conn.query(`SHOW CREATE TABLE \`${name}\``);
            out.write(`DROP TABLE IF EXISTS \`${name}\`;\n${create['Create Table']};\n\n`);
            let lastId = null;
            const [cols] = await conn.query(`SHOW COLUMNS FROM \`${name}\``);
            const hasId = cols.some((c) => c.Field === 'id');
            // Pe bucăți de câte 200 de rânduri, ca pozele să nu umple memoria
            for (let offset = 0; ; offset += 200) {
                // dateStrings: datele se copiază exact cum sunt în baza de date (fără conversii de fus orar)
                const [rows] = hasId
                    ? await conn.query({
                          sql: `SELECT * FROM \`${name}\` ${lastId === null ? '' : 'WHERE id > ?'} ORDER BY id LIMIT 200`,
                          values: lastId === null ? [] : [lastId],
                          dateStrings: true
                      })
                    : await conn.query({ sql: `SELECT * FROM \`${name}\` LIMIT 200 OFFSET ${offset}`, dateStrings: true });
                if (!rows.length) break;
                const fields = Object.keys(rows[0]).map((f) => `\`${f}\``).join(', ');
                for (const r of rows) {
                    const ok = out.write(`INSERT INTO \`${name}\` (${fields}) VALUES (${Object.values(r).map(sqlValue).join(', ')});\n`);
                    if (!ok) await new Promise((res) => out.once('drain', res));
                }
                if (hasId) lastId = rows[rows.length - 1].id;
                if (rows.length < 200) break;
            }
            out.write('\n');
        }
        out.write('SET FOREIGN_KEY_CHECKS = 1;\n');
    } finally {
        conn.release();
    }
}

/* ------------------------------------------- Păstrarea datelor ------------------------------------------- */

/**
 * Joburile terminate / arhivate mai vechi de N ani (setarea „retentionYears”, implicit 3; 0 = niciodată) se șterg
 * definitiv, cu tot ce țin de ele (obiecte, poze, semnături, etape, daune, feedback) și istoricul lor.
 * Joburile active nu se șterg niciodată.
 */
export async function purgeOldJobs() {
    const years = Number((await getSettings()).retentionYears);
    if (!Number.isInteger(years) || years < 1) return 0;
    const [rows] = await pool.query(
        `SELECT id, request_no FROM jobs
          WHERE status IN ('completed', 'archived')
            AND COALESCE(completed_at, move_date, created_at) < NOW() - INTERVAL ? YEAR
          LIMIT 200`,
        [years]
    );
    if (!rows.length) return 0;
    const ids = rows.map((r) => r.id);
    await pool.query('DELETE FROM jobs WHERE id IN (?)', [ids]);
    await pool.query("DELETE FROM audit_log WHERE entity = 'job' AND entity_id IN (?)", [ids.map(String)]);
    await pool.query("INSERT INTO audit_log (user_id, action, entity, entity_id, details) VALUES (NULL, 'jobs_purged', 'system', NULL, ?)", [
        JSON.stringify({ years, count: ids.length, requestNos: rows.map((r) => r.request_no) })
    ]);
    console.log(`[inventory] Păstrarea datelor: ${ids.length} joburi mai vechi de ${years} ani au fost șterse.`);
    return ids.length;
}

/** Rulează curățenia la pornire și apoi o dată pe zi. */
export function scheduleMaintenance() {
    const run = () => purgeOldJobs().catch((err) => reportError(err, 'data retention'));
    setTimeout(run, 60_000).unref();
    setInterval(run, 24 * 3600_000).unref();
}

export const backupFileName = () => `reloq-inventory-backup-${new Date().toISOString().slice(0, 10)}.sql`;
