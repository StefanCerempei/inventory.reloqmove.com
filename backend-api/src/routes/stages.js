// Etapele de verificare după preluare: Warehouse Unloading, Warehouse Loading, Final Delivery.
// La fiecare etapă: Bingo (fiecare sticker se scanează sau se tastează), daune cu poze, apoi închiderea etapei
// cu semnături. Etapele merg în ordine: o etapă începe doar după ce cea de dinainte e închisă.
import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { requireAuth, audit } from '../auth.js';
import { loadJob, fullJob, ensureEditable, firstIssue, isOffice } from './jobs.js';
import { STAGES, HANDOVER } from '../inventory.js';
import { getSettings } from '../settings.js';
import { alertOffice, ensureToken, customerUrl, esc } from '../alerts.js';
import { stagePdfFor } from '../documents.js';
import { notifyCustomer } from '../customerMail.js';
import { detectImage, rawImageBody, parseSignature } from '../media.js';

const router = Router();
router.use(requireAuth);

const VERIFY_KINDS = ['warehouse_in', 'warehouse_out', 'delivery'];
const MAX_DAMAGE_PHOTOS = 3;

/** Jobul + etapa cerută + dacă se poate lucra pe ea (ordinea etapelor). */
async function loadStage(req, res) {
    return loadStageCtx(req, res);
}

/** Contextul etapei pentru un job deja încărcat (folosit și de pagina publică). */
export async function stageCtx(row, kind) {
    const [stages] = await pool.query('SELECT * FROM job_stages WHERE job_id = ? ORDER BY position', [row.id]);
    const stage = stages.find((s) => s.kind === kind);
    if (!stage) return null;
    const blocker = stages.filter((s) => s.position < stage.position).find((s) => s.status !== 'done');
    return { row, stage, stages, blockedBy: blocker ? STAGES[blocker.kind] : null };
}

async function loadStageCtx(req, res) {
    const row = await loadJob(req, res);
    if (!row) return null;
    const kind = req.params.kind;
    if (!VERIFY_KINDS.includes(kind)) {
        res.status(404).json({ error: 'Stage not found.' });
        return null;
    }
    const [stages] = await pool.query('SELECT * FROM job_stages WHERE job_id = ? ORDER BY position', [row.id]);
    const stage = stages.find((s) => s.kind === kind);
    if (!stage) {
        res.status(404).json({ error: 'This job has no such stage (check Storage in Transit).' });
        return null;
    }
    const previous = stages.filter((s) => s.position < stage.position);
    const blocker = previous.find((s) => s.status !== 'done');
    return { row, stage, stages, blockedBy: blocker ? STAGES[blocker.kind] : null };
}

/** Verificările de scriere: job activ, etapa disponibilă și încă deschisă. */
function ensureStageOpen(ctx, res) {
    if (!ensureEditable(ctx.row, res)) return false;
    if (ctx.blockedBy) {
        res.status(409).json({ error: `Finish “${ctx.blockedBy}” first.` });
        return false;
    }
    if (ctx.stage.status === 'done') {
        res.status(409).json({ error: 'This stage is already closed.' });
        return false;
    }
    return true;
}

async function markStarted(stage) {
    if (stage.status === 'pending') {
        await pool.query("UPDATE job_stages SET status = 'in_progress', started_at = NOW() WHERE id = ? AND status = 'pending'", [stage.id]);
        stage.status = 'in_progress';
    }
}

/** Starea completă a etapei, pentru pagina Bingo. */
export async function stageState(ctx) {
    const { row, stage } = ctx;
    const [job, [checks], [damages], [photos], [signoffRows], [strangerRows]] = await Promise.all([
        fullJob(row),
        pool.query(
            `SELECT c.item_id, c.method, c.checked_at, u.full_name
               FROM stage_checks c LEFT JOIN users u ON u.id = c.user_id
              WHERE c.stage_id = ? ORDER BY c.checked_at DESC, c.id DESC`,
            [stage.id]
        ),
        pool.query(
            `SELECT d.*, u.full_name FROM damage_reports d LEFT JOIN users u ON u.id = d.reported_by
              WHERE d.stage_id = ? ORDER BY d.id`,
            [stage.id]
        ),
        pool.query('SELECT p.id, p.damage_id FROM damage_photos p JOIN damage_reports d ON d.id = p.damage_id WHERE d.stage_id = ? ORDER BY p.id', [stage.id]),
        pool.query('SELECT handed_name, received_name, missing_count, signed_at FROM stage_signoffs WHERE stage_id = ?', [stage.id]),
        pool.query(
            `SELECT a.details, a.created_at, u.full_name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
              WHERE a.entity = 'stage' AND a.entity_id = ? AND a.action = 'sticker_not_on_inventory' ORDER BY a.id`,
            [String(stage.id)]
        )
    ]);
    // Stickere scanate / tastate care nu sunt în inventar (sau anulate), câte o dată pe număr.
    const strangers = [];
    for (const a of strangerRows) {
        let d = {};
        try {
            d = JSON.parse(a.details || '{}');
        } catch {
            d = {};
        }
        const prev = strangers.find((x) => x.stickerNo === d.stickerNo);
        if (prev) prev.times += 1;
        else strangers.push({ stickerNo: d.stickerNo, result: d.result, by: a.full_name || '', at: new Date(a.created_at).toISOString(), times: 1 });
    }
    const byItem = new Map(job.items.map((i) => [i.id, i]));
    const active = job.items.filter((i) => !i.voided);
    const checkedIds = new Set(checks.filter((c) => byItem.get(c.item_id) && !byItem.get(c.item_id).voided).map((c) => c.item_id));
    const so = signoffRows[0];
    const fresh = job.stages.find((s) => s.id === stage.id);
    return {
        job,
        stage: { ...fresh, handover: HANDOVER[stage.kind] || null },
        blockedBy: ctx.blockedBy,
        total: active.length,
        checkedCount: checkedIds.size,
        checkedIds: [...checkedIds],
        missing: active.filter((i) => !checkedIds.has(i.id)).map((i) => i.stickerNo),
        strangers: strangers.filter((x) => !active.some((i) => i.stickerNo === x.stickerNo)),
        recent: checks.slice(0, 15).map((c) => ({
            itemId: c.item_id,
            stickerNo: byItem.get(c.item_id)?.stickerNo,
            name: byItem.get(c.item_id)?.name,
            method: c.method,
            by: c.full_name || '',
            at: new Date(c.checked_at).toISOString()
        })),
        damages: damages.map((d) => ({
            id: d.id,
            source: d.source || 'crew',
            kind: d.kind || 'damage',
            stickerNo: d.sticker_no,
            itemName: d.item_id ? byItem.get(d.item_id)?.name || '' : '',
            description: d.description,
            by: d.source === 'customer' ? `${job.signatures.delivery_customer?.name || 'Customer'} (customer)` : d.full_name || '',
            at: new Date(d.created_at).toISOString(),
            photoIds: photos.filter((p) => p.damage_id === d.id).map((p) => p.id)
        })),
        signoff: so
            ? { handedName: so.handed_name, receivedName: so.received_name, missingCount: so.missing_count, signedAt: new Date(so.signed_at).toISOString() }
            : null,
        deliveryAgreement:
            stage.kind === 'delivery' ? job.signatures.delivery_customer?.agreement || (await getSettings()).deliveryAgreement : null,
        customerTurn:
            stage.kind === 'delivery' && job.signatures.delivery_customer
                ? {
                      allDelivered: job.delivery.allDelivered,
                      anyDamage: job.delivery.anyDamage,
                      customerName: job.signatures.delivery_customer.name,
                      signedAt: job.signatures.delivery_customer.signedAt
                  }
                : null,
        driverNotes: stage.kind === 'delivery' ? job.delivery.driverNotes : ''
    };
}

router.get('/:id/stages/:kind', async (req, res) => {
    const ctx = await loadStage(req, res);
    if (!ctx) return;
    res.json(await stageState(ctx));
});

// ---------- Bingo ----------

const checkSchema = z.object({
    stickerNo: z.coerce.number().int().min(1).max(999999),
    method: z.enum(['scan', 'manual']).default('manual')
});

/** Bifează un sticker. Răspunsul spune clar ce s-a întâmplat: ok / nu există / deja bifat / anulat. */
router.post('/:id/stages/:kind/check', async (req, res) => {
    const ctx = await loadStage(req, res);
    if (!ctx || !ensureStageOpen(ctx, res)) return;
    const parsed = checkSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ result: 'invalid', error: 'Enter a sticker number.' });
    const { stickerNo, method } = parsed.data;
    const [[item]] = await pool.query('SELECT id, name, voided FROM job_items WHERE job_id = ? AND sticker_no = ?', [ctx.row.id, stickerNo]);
    // Sticker care nu a fost înregistrat la preluare (sau anulat): avertizare și notat la etapă pentru birou.
    if (!item || item.voided) {
        const result = item ? 'voided' : 'unknown';
        await audit(req.user.id, 'sticker_not_on_inventory', 'stage', ctx.stage.id, { stickerNo, result, method });
        return res.status(item ? 409 : 404).json({
            result,
            stickerNo,
            error: item ? `#${stickerNo} (${item.name}) was voided at pickup.` : `#${stickerNo} is not on this inventory.`,
            state: await stageState(ctx)
        });
    }
    await markStarted(ctx.stage);
    const [r] = await pool.query('INSERT IGNORE INTO stage_checks (job_id, stage_id, item_id, method, user_id) VALUES (?, ?, ?, ?, ?)', [
        ctx.row.id,
        ctx.stage.id,
        item.id,
        method,
        req.user.id
    ]);
    if (!r.affectedRows) {
        const [[c]] = await pool.query(
            'SELECT c.checked_at, u.full_name FROM stage_checks c LEFT JOIN users u ON u.id = c.user_id WHERE c.stage_id = ? AND c.item_id = ?',
            [ctx.stage.id, item.id]
        );
        return res.status(409).json({
            result: 'duplicate',
            error: `#${stickerNo} (${item.name}) is already checked${c?.full_name ? ` by ${c.full_name}` : ''}.`,
            state: await stageState(ctx)
        });
    }
    res.json({ result: 'ok', stickerNo, name: item.name, state: await stageState(ctx) });
});

/** Anulează o bifă greșită. */
router.post('/:id/stages/:kind/uncheck', async (req, res) => {
    const ctx = await loadStage(req, res);
    if (!ctx || !ensureStageOpen(ctx, res)) return;
    const stickerNo = Number(req.body?.stickerNo) || 0;
    const [r] = await pool.query(
        'DELETE c FROM stage_checks c JOIN job_items i ON i.id = c.item_id WHERE c.stage_id = ? AND i.sticker_no = ? AND i.job_id = ?',
        [ctx.stage.id, stickerNo, ctx.row.id]
    );
    if (!r.affectedRows) return res.status(404).json({ error: `#${stickerNo} is not checked.` });
    await audit(req.user.id, 'stage_uncheck', 'job', ctx.row.id, { stage: ctx.stage.kind, sticker: stickerNo });
    res.json({ state: await stageState(ctx) });
});

/** „Check All”: bifează tot ce a rămas (cu confirmare în aplicație). */
router.post('/:id/stages/:kind/check-all', async (req, res) => {
    const ctx = await loadStage(req, res);
    if (!ctx || !ensureStageOpen(ctx, res)) return;
    if (req.body?.confirm !== true) return res.status(400).json({ error: 'Please confirm Check All.' });
    await markStarted(ctx.stage);
    const [r] = await pool.query(
        `INSERT IGNORE INTO stage_checks (job_id, stage_id, item_id, method, user_id)
         SELECT ?, ?, i.id, 'all', ? FROM job_items i WHERE i.job_id = ? AND i.voided = 0`,
        [ctx.row.id, ctx.stage.id, req.user.id, ctx.row.id]
    );
    await audit(req.user.id, 'stage_check_all', 'job', ctx.row.id, { stage: ctx.stage.kind, added: r.affectedRows });
    res.json({ added: r.affectedRows, state: await stageState(ctx) });
});

// ---------- Daune ----------

const damageSchema = z.object({
    stickerNo: z.coerce.number().int().min(1).max(999999).nullable().optional(),
    description: z.string().trim().min(3).max(1000)
});

router.post('/:id/stages/:kind/damages', async (req, res) => {
    const ctx = await loadStage(req, res);
    if (!ctx || !ensureStageOpen(ctx, res)) return;
    const parsed = damageSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: firstIssue(parsed, { description: 'Describe the damage.', stickerNo: 'Check the sticker number.' }) });
    const { stickerNo, description } = parsed.data;
    let itemId = null;
    if (stickerNo) {
        const [[item]] = await pool.query('SELECT id FROM job_items WHERE job_id = ? AND sticker_no = ?', [ctx.row.id, stickerNo]);
        if (!item) return res.status(404).json({ error: `#${stickerNo} is not on this inventory.` });
        itemId = item.id;
    }
    await markStarted(ctx.stage);
    const [r] = await pool.query('INSERT INTO damage_reports (job_id, stage_id, item_id, sticker_no, description, reported_by) VALUES (?, ?, ?, ?, ?, ?)', [
        ctx.row.id,
        ctx.stage.id,
        itemId,
        stickerNo || null,
        description,
        req.user.id
    ]);
    await audit(req.user.id, 'damage_reported', 'job', ctx.row.id, { stage: ctx.stage.kind, damageId: r.insertId, sticker: stickerNo || null });
    res.status(201).json({ damageId: r.insertId, state: await stageState(ctx) });
});

async function loadDamage(ctx, req, res) {
    const [[d]] = await pool.query('SELECT * FROM damage_reports WHERE id = ? AND stage_id = ?', [Number(req.params.damageId) || 0, ctx.stage.id]);
    if (!d) res.status(404).json({ error: 'Damage report not found.' });
    return d || null;
}

router.delete('/:id/stages/:kind/damages/:damageId', async (req, res) => {
    const ctx = await loadStage(req, res);
    if (!ctx || !ensureStageOpen(ctx, res)) return;
    const d = await loadDamage(ctx, req, res);
    if (!d) return;
    await pool.query('DELETE FROM damage_reports WHERE id = ?', [d.id]);
    await audit(req.user.id, 'damage_deleted', 'job', ctx.row.id, { stage: ctx.stage.kind, damageId: d.id, sticker: d.sticker_no });
    res.json({ state: await stageState(ctx) });
});

router.post('/:id/stages/:kind/damages/:damageId/photos', rawImageBody, async (req, res) => {
    const ctx = await loadStage(req, res);
    if (!ctx || !ensureStageOpen(ctx, res)) return;
    const d = await loadDamage(ctx, req, res);
    if (!d) return;
    const body = Buffer.isBuffer(req.body) ? req.body : null;
    const mime = detectImage(body);
    if (!mime) return res.status(415).json({ error: 'Only JPG, PNG or WebP photos are supported.' });
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        await conn.query('SELECT id FROM damage_reports WHERE id = ? FOR UPDATE', [d.id]);
        const [[{ n }]] = await conn.query('SELECT COUNT(*) AS n FROM damage_photos WHERE damage_id = ?', [d.id]);
        if (Number(n) >= MAX_DAMAGE_PHOTOS) {
            await conn.rollback();
            return res.status(409).json({ error: `Up to ${MAX_DAMAGE_PHOTOS} photos per damage report.` });
        }
        await conn.query('INSERT INTO damage_photos (job_id, damage_id, mime, size_bytes, data) VALUES (?, ?, ?, ?, ?)', [ctx.row.id, d.id, mime, body.length, body]);
        await conn.commit();
    } catch (err) {
        await conn.rollback().catch(() => {});
        throw err;
    } finally {
        conn.release();
    }
    res.status(201).json({ state: await stageState(ctx) });
});

router.get('/:id/damage-photos/:photoId', async (req, res) => {
    const row = await loadJob(req, res);
    if (!row) return;
    const [[p]] = await pool.query('SELECT mime, data FROM damage_photos WHERE id = ? AND job_id = ?', [Number(req.params.photoId) || 0, row.id]);
    if (!p) return res.status(404).json({ error: 'Photo not found.' });
    res.set({ 'Content-Type': p.mime, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
    res.send(p.data);
});

// ---------- Customer's Turn (Final Delivery) ----------

const customerTurnSchema = z.object({
    allDelivered: z.boolean(),
    anyDamage: z.boolean(),
    reports: z
        .array(
            z.object({
                stickerNo: z.coerce.number().int().min(1).max(999999).nullable().optional(),
                kind: z.enum(['missing', 'damage']),
                description: z.string().trim().max(1000).optional().default('')
            })
        )
        .max(50)
        .default([]),
    customerName: z.string().trim().min(2).max(120),
    customerSignature: z.string().max(800000),
    accepted: z.literal(true)
});

/**
 * Șoferul dă telefonul clientului: s-a livrat tot? au fost daune? Clientul poate trece obiecte lipsă sau deteriorate
 * (pozele se adaugă apoi la fiecare raport), își scrie numele și semnează (Delivery – Customer).
 */
router.post('/:id/stages/delivery/customer-turn', async (req, res) => {
    req.params.kind = 'delivery';
    const ctx = await loadStage(req, res);
    if (!ctx || !ensureStageOpen(ctx, res)) return;
    const parsed = customerTurnSchema.safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ error: firstIssue(parsed, { customerName: 'Enter your name.', accepted: 'Please confirm the statement.', reports: 'Check the reported items.' }) });
    const d = parsed.data;
    const img = parseSignature(d.customerSignature);
    if (!img) return res.status(400).json({ error: 'Please sign.' });

    // Fiecare raport cu sticker trebuie să fie pe inventar
    const [items] = await pool.query('SELECT id, sticker_no FROM job_items WHERE job_id = ?', [ctx.row.id]);
    for (const r of d.reports) {
        if (r.stickerNo && !items.some((i) => i.sticker_no === r.stickerNo)) return res.status(400).json({ error: `#${r.stickerNo} is not on this inventory.` });
        if (!r.stickerNo && r.description.length < 3) return res.status(400).json({ error: 'Describe the problem or enter the sticker number.' });
    }
    const settings = await getSettings();
    const conn = await pool.getConnection();
    const reportIds = [];
    try {
        await conn.beginTransaction();
        await conn.query(
            `INSERT INTO job_signatures (job_id, kind, signer_name, image, agreement, user_id, ip, user_agent)
             VALUES (?, 'delivery_customer', ?, ?, ?, ?, ?, ?)`,
            [ctx.row.id, d.customerName, img, settings.deliveryAgreement, req.user.id, req.ip || null, String(req.get('user-agent') || '').slice(0, 255)]
        );
        await conn.query('UPDATE jobs SET delivery_all_received = ?, delivery_any_damage = ? WHERE id = ?', [d.allDelivered ? 1 : 0, d.anyDamage ? 1 : 0, ctx.row.id]);
        for (const r of d.reports) {
            const item = r.stickerNo ? items.find((i) => i.sticker_no === r.stickerNo) : null;
            const text = r.description || (r.kind === 'missing' ? 'Not received.' : 'Damaged.');
            const [ins] = await conn.query(
                `INSERT INTO damage_reports (job_id, stage_id, item_id, sticker_no, description, reported_by, source, kind)
                 VALUES (?, ?, ?, ?, ?, ?, 'customer', ?)`,
                [ctx.row.id, ctx.stage.id, item?.id || null, r.stickerNo || null, text, req.user.id, r.kind]
            );
            reportIds.push(ins.insertId);
        }
        await conn.commit();
    } catch (err) {
        await conn.rollback().catch(() => {});
        if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'The customer has already signed.' });
        throw err;
    } finally {
        conn.release();
    }
    await markStarted(ctx.stage);
    await audit(req.user.id, 'customer_turn', 'job', ctx.row.id, { allDelivered: d.allDelivered, anyDamage: d.anyDamage, reports: d.reports.length });
    const [[row]] = await pool.query("SELECT j.*, DATE_FORMAT(j.move_date, '%Y-%m-%d') AS move_day FROM jobs j WHERE j.id = ?", [ctx.row.id]);
    ctx.row = row;
    res.json({ reportIds, state: await stageState(ctx) });
});

const finishSchema = z.object({
    carrierName: z.string().trim().min(2).max(120),
    carrierSignature: z.string().max(800000),
    driverNotes: z.string().trim().max(2000).optional().default(''),
    acceptMissing: z.boolean().optional().default(false)
});

/** Șoferul preia telefonul, poate adăuga probleme proprii, semnează (Delivery – Carrier) și închide jobul. */
async function finishDelivery(ctx, req, res) {
    const parsed = finishSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: firstIssue(parsed, { carrierName: "Enter the driver's name." }) });
    const d = parsed.data;
    const img = parseSignature(d.carrierSignature);
    if (!img) return res.status(400).json({ error: 'The driver must sign.' });
    const state = await stageState(ctx);
    if (!state.customerTurn) return res.status(409).json({ error: "The customer's turn comes first." });
    if (state.total === 0) return res.status(400).json({ error: 'This job has no items to verify.' });
    if (state.missing.length && !d.acceptMissing)
        return res.status(409).json({ error: `${state.missing.length} item(s) are not checked yet.`, missing: state.missing });

    const ip = req.ip || null;
    const ua = String(req.get('user-agent') || '').slice(0, 255);
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const [[locked]] = await conn.query('SELECT status FROM job_stages WHERE id = ? FOR UPDATE', [ctx.stage.id]);
        if (locked.status === 'done') {
            await conn.rollback();
            return res.status(409).json({ error: 'This delivery is already finished.' });
        }
        await conn.query(
            `INSERT INTO job_signatures (job_id, kind, signer_name, image, agreement, user_id, ip, user_agent)
             VALUES (?, 'delivery_carrier', ?, ?, NULL, ?, ?, ?)`,
            [ctx.row.id, d.carrierName, img, req.user.id, ip, ua]
        );
        await conn.query(
            `INSERT INTO stage_signoffs (stage_id, job_id, handed_name, handed_image, received_name, received_image, missing_count, user_id, ip, user_agent)
             SELECT ?, ?, ?, ?, signer_name, image, ?, ?, ?, ? FROM job_signatures WHERE job_id = ? AND kind = 'delivery_customer'`,
            [ctx.stage.id, ctx.row.id, d.carrierName, img, state.missing.length, req.user.id, ip, ua, ctx.row.id]
        );
        await conn.query("UPDATE job_stages SET status = 'done', started_at = COALESCE(started_at, NOW()), completed_at = NOW() WHERE id = ?", [ctx.stage.id]);
        await conn.query("UPDATE jobs SET status = 'completed', completed_at = NOW(), driver_notes = ? WHERE id = ?", [d.driverNotes || null, ctx.row.id]);
        await conn.commit();
    } catch (err) {
        await conn.rollback().catch(() => {});
        if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'This delivery is already signed.' });
        throw err;
    } finally {
        conn.release();
    }
    await audit(req.user.id, 'job_completed', 'job', ctx.row.id, { carrier: d.carrierName, missing: state.missing });
    await ensureToken(ctx.row.id);
    const [[row]] = await pool.query("SELECT j.*, DATE_FORMAT(j.move_date, '%Y-%m-%d') AS move_day FROM jobs j WHERE j.id = ?", [ctx.row.id]);
    ctx.row = row;
    ctx.stage.status = 'done';
    const fresh = await stageState(ctx);
    res.json({ state: fresh });
    notifyCustomer(row.id, 'delivery', req.user.id);

    // Alerta pentru birou (după răspuns, ca șoferul să nu aștepte emailul)
    const damages = fresh.damages.filter((x) => x.kind === 'damage').length;
    const missingReports = fresh.damages.filter((x) => x.kind === 'missing').length;
    const issues = [
        damages && `${damages} damage report${damages > 1 ? 's' : ''}`,
        missingReports && `${missingReports} missing item report${missingReports > 1 ? 's' : ''}`,
        fresh.signoff?.missingCount && `${fresh.signoff.missingCount} sticker(s) not verified`
    ].filter(Boolean);
    const pdf = await stagePdfFor(row, 'delivery').catch(() => null);
    alertOffice({
        subject: `${issues.length ? '⚠️ ' : ''}Job completed: #${row.request_no} ${row.customer_name}`,
        title: `Job #${row.request_no} completed`,
        intro: `${esc(row.customer_name)}'s delivery was signed by ${esc(fresh.customerTurn?.customerName || 'the customer')} and ${esc(d.carrierName)}.<br>${
            issues.length ? `<strong style="color:#b42318">${esc(issues.join(' · '))}</strong>` : 'No damage or missing items reported.'
        }${d.driverNotes ? `<br><br><em>Driver notes:</em> ${esc(d.driverNotes)}` : ''}`,
        jobId: row.id,
        attachments: pdf ? [{ filename: pdf.filename, content: pdf.buffer }] : undefined
    });
}

// ---------- Închiderea etapei ----------

const sig = z.string().max(800000);
const completeSchema = z.object({
    handedName: z.string().trim().min(2).max(120),
    handedSignature: sig,
    receivedName: z.string().trim().min(2).max(120),
    receivedSignature: sig,
    acceptMissing: z.boolean().optional().default(false)
});

const NAME_LABELS = { handedName: 'Enter who hands over the items.', receivedName: 'Enter who receives the items.' };

/**
 * Depozit: cine predă + cine primește, ambele semnături.
 * Final Delivery: predă șoferul (Delivery – Carrier), primește clientul (Delivery – Customer); jobul devine „Completed”.
 * Dacă lipsesc stickere nebifate, închiderea cere confirmare explicită (acceptMissing) și numărul rămâne în PDF.
 */
router.post('/:id/stages/:kind/complete', async (req, res) => {
    const ctx = await loadStage(req, res);
    if (!ctx || !ensureStageOpen(ctx, res)) return;
    if (ctx.stage.kind === 'delivery') return finishDelivery(ctx, req, res);
    const parsed = completeSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: firstIssue(parsed, NAME_LABELS) });
    const d = parsed.data;
    const handedImg = parseSignature(d.handedSignature);
    const receivedImg = parseSignature(d.receivedSignature);
    if (!handedImg || !receivedImg) return res.status(400).json({ error: 'Both signatures are required.' });

    const state = await stageState(ctx);
    if (state.total === 0) return res.status(400).json({ error: 'This job has no items to verify.' });
    if (state.missing.length && !d.acceptMissing)
        return res.status(409).json({ error: `${state.missing.length} item(s) are not checked yet.`, missing: state.missing });

    const ip = req.ip || null;
    const ua = String(req.get('user-agent') || '').slice(0, 255);
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const [[locked]] = await conn.query('SELECT status FROM job_stages WHERE id = ? FOR UPDATE', [ctx.stage.id]);
        if (locked.status === 'done') {
            await conn.rollback();
            return res.status(409).json({ error: 'This stage is already closed.' });
        }
        await conn.query(
            `INSERT INTO stage_signoffs (stage_id, job_id, handed_name, handed_image, received_name, received_image, missing_count, user_id, ip, user_agent)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [ctx.stage.id, ctx.row.id, d.handedName, handedImg, d.receivedName, receivedImg, state.missing.length, req.user.id, ip, ua]
        );
        await conn.query("UPDATE job_stages SET status = 'done', started_at = COALESCE(started_at, NOW()), completed_at = NOW() WHERE id = ?", [ctx.stage.id]);
        await conn.commit();
    } catch (err) {
        await conn.rollback().catch(() => {});
        if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'This stage is already signed.' });
        throw err;
    } finally {
        conn.release();
    }
    await audit(req.user.id, 'stage_completed', 'job', ctx.row.id, {
        stage: ctx.stage.kind,
        handed: d.handedName,
        received: d.receivedName,
        missing: state.missing
    });
    const [[row]] = await pool.query("SELECT j.*, DATE_FORMAT(j.move_date, '%Y-%m-%d') AS move_day FROM jobs j WHERE j.id = ?", [ctx.row.id]);
    ctx.row = row;
    ctx.stage.status = 'done';
    res.json({ state: await stageState(ctx) });
    notifyCustomer(row.id, ctx.stage.kind, req.user.id);
});

router.get('/:id/stages/:kind/signoff/:side', async (req, res) => {
    const ctx = await loadStage(req, res);
    if (!ctx) return;
    const col = req.params.side === 'handed' ? 'handed_image' : req.params.side === 'received' ? 'received_image' : null;
    if (!col) return res.status(404).end();
    const [[r]] = await pool.query(`SELECT ${col} AS image FROM stage_signoffs WHERE stage_id = ?`, [ctx.stage.id]);
    if (!r) return res.status(404).end();
    res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=86400' });
    res.send(r.image);
});

// ---------- PDF Bingo ----------

router.get('/:id/stages/:kind/bingo.pdf', async (req, res) => {
    const ctx = await loadStage(req, res);
    if (!ctx) return;
    const pdf = await stagePdfFor(ctx.row, ctx.stage.kind);
    res.set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': `${req.query.download ? 'attachment' : 'inline'}; filename="${pdf.filename}"`,
        'Cache-Control': 'private, no-store'
    });
    res.send(pdf.buffer);
});

// ---------- Depozit (biroul) ----------

/** Joburile cu obiecte în depozit: intrate (Warehouse Unloading închis), încă nescoase (Warehouse Loading neînchis). */
router.get('/storage/list', async (req, res) => {
    if (!isOffice(req.user)) return res.status(403).json({ error: 'Office access only.' });
    const [rows] = await pool.query(
        `SELECT j.id, j.request_no, j.lot_no, j.customer_name, j.customer_phone, j.delivery_address, j.warehouse_name, j.warehouse_address, j.warehouse_unit, a.completed_at AS stored_at,
                (SELECT GROUP_CONCAT(CONCAT('#', i.sticker_no, ' ', i.name) SEPARATOR ' | ') FROM job_items i WHERE i.job_id = j.id AND i.voided = 0) AS item_list,
                DATEDIFF(NOW(), a.completed_at) AS days,
                (SELECT COUNT(*) FROM job_items i WHERE i.job_id = j.id AND i.voided = 0) AS items,
                (SELECT COALESCE(SUM(cf), 0) FROM job_items i WHERE i.job_id = j.id AND i.voided = 0) AS cf,
                b.status AS out_status
           FROM jobs j
           JOIN job_stages a ON a.job_id = j.id AND a.kind = 'warehouse_in' AND a.status = 'done'
           JOIN job_stages b ON b.job_id = j.id AND b.kind = 'warehouse_out' AND b.status <> 'done'
          WHERE j.status = 'open'
          ORDER BY a.completed_at`
    );
    // Fără limită de timp: doar de câte zile stau obiectele în depozit.
    res.json({
        jobs: rows.map((r) => {
            const days = Math.max(0, Number(r.days) || 0);
            return {
                id: r.id,
                requestNo: r.request_no,
                lotNo: r.lot_no || '',
                customerName: r.customer_name,
                customerPhone: r.customer_phone || '',
                deliveryAddress: r.delivery_address || '',
                itemList: r.item_list || '',
                warehouseName: r.warehouse_name || '',
                warehouseAddress: r.warehouse_address || '',
                warehouseUnit: r.warehouse_unit || '',
                storedAt: new Date(r.stored_at).toISOString(),
                days,
                items: Number(r.items),
                cf: Number(r.cf),
                loadingStarted: r.out_status === 'in_progress'
            };
        })
    });
});

export default router;
