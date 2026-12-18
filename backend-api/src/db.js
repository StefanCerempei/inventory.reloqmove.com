import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import { config } from './config.js';

export const pool = mysql.createPool({
    ...config.db,
    waitForConnections: true,
    connectionLimit: 10,
    charset: 'utf8mb4',
    timezone: 'Z',
    decimalNumbers: true
});

const schemaPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'schema.sql');

/** Creează tabelele care lipsesc și primul cont de administrator (din ADMIN_EMAIL / ADMIN_PASSWORD). */
export async function migrate() {
    const sql = await fs.readFile(schemaPath, 'utf8');
    const statements = sql
        .split(/;\s*(?:\r?\n|$)/)
        .map((s) => s.replace(/^\s*--.*$/gm, '').trim())
        .filter(Boolean);
    for (const statement of statements) await pool.query(statement);
    await addColumns();
    await seedAdmin();
    await seedCatalog();
}

/** Coloane adăugate după prima versiune (CREATE TABLE IF NOT EXISTS nu modifică tabelele existente). */
async function addColumnIfMissing(table, column, definition) {
    const [[r]] = await pool.query(
        'SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
        [table, column]
    );
    if (!Number(r.n)) await pool.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
}

async function addColumns() {
    // Rolul Developer (acces complet, ca administratorul) pentru bazele create înainte de el
    const [[roleCol]] = await pool.query(
        "SELECT COLUMN_TYPE AS t FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'role'"
    );
    if (roleCol && !String(roleCol.t).includes('developer')) {
        await pool.query("ALTER TABLE users MODIFY role ENUM('admin', 'developer', 'dispatcher', 'driver') NOT NULL");
    }
    // Linkul clientului (fără cont) și finalizarea livrării
    await addColumnIfMissing('jobs', 'public_token', 'CHAR(32) NULL');
    await addColumnIfMissing('jobs', 'completed_at', 'DATETIME NULL');
    await addColumnIfMissing('jobs', 'delivery_all_received', 'TINYINT(1) NULL');
    await addColumnIfMissing('jobs', 'delivery_any_damage', 'TINYINT(1) NULL');
    await addColumnIfMissing('jobs', 'driver_notes', 'TEXT NULL');
    await addColumnIfMissing('jobs', 'storage_alert_sent_at', 'DATETIME NULL');
    await addColumnIfMissing('jobs', 'sticker_type', "ENUM('qr', 'plain') NOT NULL DEFAULT 'plain'");
    const [[idx]] = await pool.query(
        "SELECT COUNT(*) AS n FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'jobs' AND INDEX_NAME = 'uq_jobs_token'"
    );
    if (!Number(idx.n)) await pool.query('ALTER TABLE jobs ADD UNIQUE KEY uq_jobs_token (public_token)');
    // Daunele: raportate de echipă sau de client (Customer's Turn); daună sau obiect lipsă
    await addColumnIfMissing('damage_reports', 'source', "ENUM('crew', 'customer', 'driver') NOT NULL DEFAULT 'crew'");
    await addColumnIfMissing('damage_reports', 'kind', "ENUM('damage', 'missing') NOT NULL DEFAULT 'damage'");
}

/** Catalogul inițial, doar dacă e gol (modificările biroului nu se suprascriu). */
async function seedCatalog() {
    const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM catalog_items');
    if (n > 0) return;
    const { CATALOG_SEED } = await import('./inventory.js');
    await pool.query('INSERT INTO catalog_items (name, room, cf, size) VALUES ?', [CATALOG_SEED]);
}

async function seedAdmin() {
    const [[{ n }]] = await pool.query("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'");
    if (n > 0) return;
    if (!config.adminEmail || !config.adminPassword || config.adminPassword.length < 10) {
        console.warn('[inventory] Niciun administrator: setează ADMIN_EMAIL și ADMIN_PASSWORD (minim 10 caractere).');
        return;
    }
    const hash = await bcrypt.hash(config.adminPassword, 12);
    await pool.query("INSERT INTO users (role, full_name, email, password_hash) VALUES ('admin', ?, ?, ?)", [
        config.adminName,
        config.adminEmail,
        hash
    ]);
    console.log(`[inventory] Cont de administrator creat: ${config.adminEmail}`);
}
