// Pagina clientului, prin link, fără cont: inventarul, raportul de livrare, PDF-urile și feedback-ul.
// Linkul rămâne valabil până la livrare și încă N zile după (Setări → linkDays).
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { pool } from '../db.js';
import { fullJob, JOB_COLUMNS } from './jobs.js';
import { stageCtx, stageState } from './stages.js';
import { inventoryPdfFor, stagePdfFor } from '../documents.js';
import { getSettings } from '../settings.js';
import { alertOffice, esc } from '../alerts.js';
import { SERVICE_TYPES, MOVE_TYPES, MATERIALS } from '../inventory.js';
import { COMPANY } from '../pdf.js';

const router = Router();
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false });
router.use(limiter);

const labelOf = (list, key) => list.find((x) => x.key === key)?.label || key;

/** Jobul după token; null dacă nu există sau linkul a expirat (răspunsul e trimis aici). */
async function loadByToken(req, res) {
    const token = String(req.params.token || '');
    if (!/^[A-Za-z0-9_-]{20,40}$/.test(token)) {
        res.status(404).json({ error: 'not_found', phone: COMPANY.phone });
        return null;
    }
    const [[row]] = await pool.query(`SELECT ${JOB_COLUMNS} FROM jobs j WHERE j.public_token = ?`, [token]);
    if (!row) {
        res.status(404).json({ error: 'not_found', phone: COMPANY.phone });
        return null;
    }
    const { linkDays } = await getSettings();
    const days = Number(linkDays) || 30;
    if (row.completed_at && Date.now() - new Date(row.completed_at).getTime() > days * 86400000) {
        res.status(410).json({ error: 'expired', phone: COMPANY.phone });
        return null;
    }
    return row;
}

router.get('/:token', async (req, res) => {
    const row = await loadByToken(req, res);
    if (!row) return;
    const job = await fullJob(row);
    const delivered = row.status === 'completed';
    let delivery = null;
    if (delivered) {
        const ctx = await stageCtx(row, 'delivery');
        const st = ctx ? await stageState(ctx) : null;
        delivery = st && {
            verified: st.checkedCount,
            total: st.total,
            reports: st.damages.map((d) => ({ kind: d.kind, source: d.source, stickerNo: d.stickerNo, itemName: d.itemName, description: d.description })),
            customerName: st.customerTurn?.customerName || '',
            signedAt: job.signatures.delivery_customer?.signedAt || null
        };
    }
    const [[fb]] = await pool.query('SELECT rating FROM job_feedback WHERE job_id = ?', [row.id]);
    const settings = await getSettings();
    res.set('Cache-Control', 'private, no-store');
    res.json({
        company: { name: COMPANY.name, phone: COMPANY.phone, web: 'https://reloqmove.com' },
        job: {
            requestNo: job.requestNo,
            lotNo: job.lotNo,
            customerName: job.customerName,
            moveDate: job.moveDate,
            pickupAddress: job.pickupAddress,
            deliveryAddress: job.deliveryAddress,
            serviceType: labelOf(SERVICE_TYPES, job.serviceType),
            moveType: labelOf(MOVE_TYPES, job.moveType),
            storageInTransit: job.storageInTransit,
            status: delivered ? 'delivered' : job.inventoryLocked ? 'in_transit' : 'pickup'
        },
        stages: job.stages.map((s) => ({ label: s.label, status: s.status, completedAt: s.completedAt })),
        items: job.items.map((i) => ({ stickerNo: i.stickerNo, name: i.name, size: i.size, conditions: i.conditions, cf: i.cf, voided: i.voided })),
        totals: job.totals,
        materials: MATERIALS.filter((m) => job.materials[m.key] > 0).map((m) => ({ label: m.label, qty: job.materials[m.key] })),
        pickupSigned: job.signatures.pickup_customer ? { name: job.signatures.pickup_customer.name, at: job.signatures.pickup_customer.signedAt } : null,
        delivery,
        feedback: fb ? { rating: fb.rating } : null,
        reviewLinks: fb?.rating === 'good' ? reviewLinks(settings) : []
    });
});

const reviewLinks = (s) =>
    [
        s.googleReviewUrl && { name: 'Google', url: s.googleReviewUrl },
        s.yelpReviewUrl && { name: 'Yelp', url: s.yelpReviewUrl }
    ].filter(Boolean);

router.get('/:token/inventory.pdf', async (req, res) => {
    const row = await loadByToken(req, res);
    if (!row) return;
    const pdf = await inventoryPdfFor(row);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${pdf.filename}"`, 'Cache-Control': 'private, no-store' });
    res.send(pdf.buffer);
});

router.get('/:token/delivery.pdf', async (req, res) => {
    const row = await loadByToken(req, res);
    if (!row) return;
    if (row.status !== 'completed') return res.status(404).json({ error: 'The delivery report is ready after delivery.' });
    const pdf = await stagePdfFor(row, 'delivery');
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${pdf.filename}"`, 'Cache-Control': 'private, no-store' });
    res.send(pdf.buffer);
});

const feedbackSchema = z.object({ rating: z.enum(['good', 'bad']), message: z.string().trim().max(3000).optional().default('') });

/** „Good / Not good”. Cei mulțumiți primesc linkurile de recenzie; ceilalți scriu un mesaj privat către birou. */
router.post('/:token/feedback', async (req, res) => {
    const row = await loadByToken(req, res);
    if (!row) return;
    if (row.status !== 'completed') return res.status(409).json({ error: 'Feedback opens after delivery.' });
    const parsed = feedbackSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Choose Good or Not good.' });
    const { rating, message } = parsed.data;
    if (rating === 'bad' && message.length < 3) return res.status(400).json({ error: 'Please tell us what went wrong.' });
    const [r] = await pool.query('INSERT IGNORE INTO job_feedback (job_id, rating, message, ip) VALUES (?, ?, ?, ?)', [row.id, rating, message || null, req.ip || null]);
    if (!r.affectedRows) return res.status(409).json({ error: 'Thank you — your feedback was already received.' });
    const settings = await getSettings();
    res.json({ rating, reviewLinks: rating === 'good' ? reviewLinks(settings) : [] });
    alertOffice({
        subject: `${rating === 'bad' ? '⚠️ Negative feedback' : 'Feedback'}: #${row.request_no} ${row.customer_name}`,
        title: rating === 'bad' ? 'A customer is not happy' : 'A customer is happy',
        intro: `${esc(row.customer_name)} (Request #${esc(row.request_no)}) answered <strong>${rating === 'bad' ? 'Not good' : 'Good'}</strong>.${
            message ? `<br><br>“${esc(message)}”` : ''
        }`,
        jobId: row.id
    });
});

export default router;
