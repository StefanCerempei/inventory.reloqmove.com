// Etapele de verificare după preluare: Warehouse Unloading, Warehouse Loading, Final Delivery.
// La fiecare etapă: Bingo (fiecare sticker se scanează sau se tastează), daune cu poze, apoi închiderea etapei
// cu semnături. Etapele merg în ordine: o etapă începe doar după ce cea de dinainte e închisă.
import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { requireAuth, audit } from '../auth.js';
import { loadJob, fullJob, ensureEditable, firstIssue, isOffice } from './jobs.js';
import { STAGES, HANDOVER, DELIVERY_AGREEMENT } from '../inventory.js';
import { detectImage, rawImageBody, parseSignature } from '../media.js';
import { buildBingoPdf } from '../pdf.js';

const router = Router();
router.use(requireAuth);

const VERIFY_KINDS = ['warehouse_in', 'warehouse_out', 'delivery'];
const MAX_DAMAGE_PHOTOS = 3;

/** Jobul + etapa cerută + dacă se poate lucra pe ea (ordinea etapelor). */
async function loadStage(req, res) {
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
async function stageState(ctx) {
    const { row, stage } = ctx;
    const [job, [checks], [damages], [photos], [signoffRows]] = await Promise.all([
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
        pool.query('SELECT handed_name, received_name, missing_count, signed_at FROM stage_signoffs WHERE stage_id = ?', [stage.id])
    ]);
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
            stickerNo: d.sticker_no,
            itemName: d.item_id ? byItem.get(d.item_id)?.name || '' : '',
            description: d.description,
            by: d.full_name || '',
            at: new Date(d.created_at).toISOString(),
            photoIds: photos.filter((p) => p.damage_id === d.id).map((p) => p.id)
        })),
        signoff: so
            ? { handedName: so.handed_name, receivedName: so.received_name, missingCount: so.missing_count, signedAt: new Date(so.signed_at).toISOString() }
            : null,
        deliveryAgreement: stage.kind === 'delivery' ? DELIVERY_AGREEMENT : null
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
    if (!item) return res.status(404).json({ result: 'unknown', error: `#${stickerNo} is not on this inventory.` });
    if (item.voided) return res.status(409).json({ result: 'voided', error: `#${stickerNo} (${item.name}) was voided at pickup.` });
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
        if (ctx.stage.kind === 'delivery') {
            await conn.query(
                `INSERT INTO job_signatures (job_id, kind, signer_name, image, agreement, user_id, ip, user_agent) VALUES
                 (?, 'delivery_carrier', ?, ?, NULL, ?, ?, ?), (?, 'delivery_customer', ?, ?, ?, ?, ?, ?)`,
                [ctx.row.id, d.handedName, handedImg, req.user.id, ip, ua, ctx.row.id, d.receivedName, receivedImg, DELIVERY_AGREEMENT, req.user.id, ip, ua]
            );
            await conn.query("UPDATE jobs SET status = 'completed' WHERE id = ?", [ctx.row.id]);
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
    const state = await stageState(ctx);
    const [[so]] = await pool.query('SELECT handed_image, received_image FROM stage_signoffs WHERE stage_id = ?', [ctx.stage.id]);
    const [photoCounts] = await pool.query(
        'SELECT p.damage_id, COUNT(*) AS n FROM damage_photos p JOIN damage_reports d ON d.id = p.damage_id WHERE d.stage_id = ? GROUP BY p.damage_id',
        [ctx.stage.id]
    );
    const pdf = await buildBingoPdf(state, { handed: so?.handed_image, received: so?.received_image }, photoCounts);
    const name = `RELOQ-Bingo-${String(state.job.requestNo).replace(/[^A-Za-z0-9_-]+/g, '-')}-${ctx.stage.kind}.pdf`;
    res.set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': `${req.query.download ? 'attachment' : 'inline'}; filename="${name}"`,
        'Cache-Control': 'private, no-store'
    });
    res.send(pdf);
});

// ---------- Depozit (biroul) ----------

/** Joburile cu obiecte în depozit: intrate (Warehouse Unloading închis), încă nescoase (Warehouse Loading neînchis). */
router.get('/storage/list', async (req, res) => {
    if (!isOffice(req.user)) return res.status(403).json({ error: 'Office access only.' });
    const [rows] = await pool.query(
        `SELECT j.id, j.request_no, j.lot_no, j.customer_name, j.delivery_address, a.completed_at AS stored_at,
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
    const { STORAGE_LIMIT_DAYS, STORAGE_ALERT_DAYS } = await import('../inventory.js');
    res.json({
        limitDays: STORAGE_LIMIT_DAYS,
        alertDays: STORAGE_ALERT_DAYS,
        jobs: rows.map((r) => {
            const days = Number(r.days) || 0;
            const left = STORAGE_LIMIT_DAYS - days;
            return {
                id: r.id,
                requestNo: r.request_no,
                lotNo: r.lot_no || '',
                customerName: r.customer_name,
                deliveryAddress: r.delivery_address || '',
                storedAt: new Date(r.stored_at).toISOString(),
                days,
                daysLeft: left,
                alert: left <= STORAGE_ALERT_DAYS ? (left < 0 ? 'overdue' : 'soon') : null,
                items: Number(r.items),
                cf: Number(r.cf),
                loadingStarted: r.out_status === 'in_progress'
            };
        })
    });
});

export default router;
