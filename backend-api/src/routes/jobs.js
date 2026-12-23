// Joburile și inventarul lor.
// Biroul (admin / dispecer) vede și gestionează toate joburile; șoferul vede doar joburile la care e atribuit
// și poate crea un job direct pe teren (devine automat Team Lead).
import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { requireAuth, normalizePhone, validPhone, formatPhone, audit } from '../auth.js';
import {
    LBS_PER_CF,
    SERVICE_TYPES,
    VEHICLE_TYPES,
    MOVE_TYPES,
    STAGES,
    stagesFor,
    CONDITION_CODES,
    CONDITION_SET,
    MATERIALS,
    MATERIAL_KEYS,
    SIGNATURE_KINDS,
    PICKUP_AGREEMENT,
    round2
} from '../inventory.js';
import { detectImage, rawImageBody, MAX_ITEM_PHOTOS, parseSignature } from '../media.js';
import { getSettings } from '../settings.js';
import { ensureToken, customerUrl, esc } from '../alerts.js';
import { inventoryPdfFor, stagePdfFor } from '../documents.js';
import { layout, sendMail, mailEnabled } from '../mailer.js';
import { changedFields, jobHistory, notifyAssignedDrivers } from '../jobHistory.js';
import { searchAddresses } from '../geocode.js';
import { rateLimit } from 'express-rate-limit';
import { notifyCustomer, MAX_ATTACH_BYTES } from '../customerMail.js';
import { sqlToday } from '../localDate.js';

const router = Router();
router.use(requireAuth);

export const isOffice = (user) => ['admin', 'developer', 'dispatcher'].includes(user.role);

// ---------- Conversii pentru răspunsuri ----------

function parseMaterials(raw) {
    let obj = {};
    try {
        obj = raw ? JSON.parse(raw) : {};
    } catch {
        obj = {};
    }
    return Object.fromEntries(MATERIAL_KEYS.map((k) => [k, Math.max(0, Math.floor(Number(obj[k]) || 0))]));
}

/** Materialele unui obiect. Obiectele mai vechi (fără coloana completată): pătura = 1 Moving Blanket, lada = 1 Crating. */
function itemMaterials(row) {
    if (row.materials) {
        const m = parseMaterials(row.materials);
        return Object.fromEntries(Object.entries(m).filter(([, n]) => n > 0));
    }
    return defaultMaterials(row.wrap);
}
const defaultMaterials = (wrap) => (wrap === 'blanket' ? { blankets: 1 } : wrap === 'crate' ? { crating: 1 } : {});

function itemDto(row) {
    return {
        id: row.id,
        stickerNo: row.sticker_no,
        name: row.name,
        catalogId: row.catalog_id,
        size: row.size,
        packedBy: row.packed_by,
        conditions: row.conditions ? row.conditions.split(',').filter(Boolean) : [],
        wrap: row.wrap,
        materials: itemMaterials(row),
        cf: Number(row.cf),
        notes: row.notes || '',
        voided: Boolean(row.voided),
        photoIds: row.photoIds || [],
        createdAt: new Date(row.created_at).toISOString()
    };
}

function jobDto(row, extra = {}) {
    return {
        id: row.id,
        requestNo: row.request_no,
        lotNo: row.lot_no || '',
        customerName: row.customer_name,
        customerPhone: formatPhone(row.customer_phone) || '',
        customerPhone2: formatPhone(row.customer_phone2) || '',
        customerEmail: row.customer_email || '',
        pickupAddress: row.pickup_address || '',
        deliveryAddress: row.delivery_address || '',
        moveDate: row.move_day || '',
        serviceType: row.service_type,
        moveType: row.move_type,
        storageInTransit: Boolean(row.storage_in_transit),
        vehicleType: row.vehicle_type || '',
        warehouseName: row.warehouse_name || '',
        warehouseAddress: row.warehouse_address || '',
        warehouseUnit: row.warehouse_unit || '',
        stickerColor: row.sticker_color || '',
        stickerStart: row.sticker_start,
        stickerType: row.sticker_type || 'plain',
        officeNotes: row.office_notes || '',
        status: row.status,
        createdAt: new Date(row.created_at).toISOString(),
        ...extra
    };
}

const totalsOf = (items) => {
    const active = items.filter((i) => !i.voided);
    const cf = round2(active.reduce((s, i) => s + i.cf, 0));
    return { items: active.length, voided: items.length - active.length, cf, weight: Math.round(cf * LBS_PER_CF) };
};

export const JOB_COLUMNS = "j.*, DATE_FORMAT(j.move_date, '%Y-%m-%d') AS move_day";

async function teamOf(jobIds) {
    if (!jobIds.length) return new Map();
    const [rows] = await pool.query(
        `SELECT jd.job_id, jd.is_lead, u.id, u.full_name, u.phone, u.active
           FROM job_drivers jd JOIN users u ON u.id = jd.user_id
          WHERE jd.job_id IN (?) ORDER BY jd.is_lead DESC, u.full_name`,
        [jobIds]
    );
    const map = new Map();
    for (const r of rows) {
        if (!map.has(r.job_id)) map.set(r.job_id, []);
        map.get(r.job_id).push({ id: r.id, fullName: r.full_name, phone: formatPhone(r.phone), lead: Boolean(r.is_lead), active: Boolean(r.active) });
    }
    return map;
}

async function stagesOf(jobId) {
    const [[rows], [checks], [damages]] = await Promise.all([
        pool.query('SELECT * FROM job_stages WHERE job_id = ? ORDER BY position', [jobId]),
        pool.query(
            `SELECT c.stage_id, COUNT(*) AS n FROM stage_checks c JOIN job_items i ON i.id = c.item_id
              WHERE c.job_id = ? AND i.voided = 0 GROUP BY c.stage_id`,
            [jobId]
        ),
        pool.query('SELECT stage_id, COUNT(*) AS n FROM damage_reports WHERE job_id = ? GROUP BY stage_id', [jobId])
    ]);
    const count = (list, id) => Number(list.find((x) => x.stage_id === id)?.n || 0);
    return rows.map((s) => ({
        id: s.id,
        kind: s.kind,
        label: STAGES[s.kind],
        status: s.status,
        checked: count(checks, s.id),
        damages: count(damages, s.id),
        startedAt: s.started_at ? new Date(s.started_at).toISOString() : null,
        completedAt: s.completed_at ? new Date(s.completed_at).toISOString() : null
    }));
}

export async function itemsOf(jobId) {
    const [[rows], [photos]] = await Promise.all([
        pool.query('SELECT * FROM job_items WHERE job_id = ? ORDER BY sticker_no', [jobId]),
        pool.query('SELECT id, item_id FROM item_photos WHERE job_id = ? ORDER BY id', [jobId])
    ]);
    return rows.map((r) => itemDto({ ...r, photoIds: photos.filter((p) => p.item_id === r.id).map((p) => p.id) }));
}

/** Semnăturile (fără imagine): cine, când. */
async function signaturesOf(jobId) {
    const [rows] = await pool.query('SELECT kind, signer_name, agreement, signed_at FROM job_signatures WHERE job_id = ?', [jobId]);
    const out = Object.fromEntries(SIGNATURE_KINDS.map((k) => [k, null]));
    for (const r of rows) out[r.kind] = { name: r.signer_name, agreement: r.agreement || null, signedAt: new Date(r.signed_at).toISOString() };
    return out;
}

/** Jobul complet, pentru pagina jobului. */
export async function fullJob(row) {
    const [team, stages, items, signatures] = await Promise.all([teamOf([row.id]), stagesOf(row.id), itemsOf(row.id), signaturesOf(row.id)]);
    const nextSticker = items.length ? Math.max(...items.map((i) => i.stickerNo)) + 1 : row.sticker_start;
    return jobDto(row, {
        team: team.get(row.id) || [],
        stages,
        items,
        signatures,
        inventoryLocked: Boolean(signatures.pickup_customer),
        completedAt: row.completed_at ? new Date(row.completed_at).toISOString() : null,
        delivery: {
            allDelivered: row.delivery_all_received === null || row.delivery_all_received === undefined ? null : Boolean(row.delivery_all_received),
            anyDamage: row.delivery_any_damage === null || row.delivery_any_damage === undefined ? null : Boolean(row.delivery_any_damage),
            driverNotes: row.driver_notes || ''
        },
        materials: parseMaterials(row.materials),
        totals: totalsOf(items),
        nextSticker
    });
}

/** Încarcă jobul și verifică accesul (șoferul doar la joburile lui). */
export async function loadJob(req, res) {
    const id = Number(req.params.id);
    const [[row]] = await pool.query(`SELECT ${JOB_COLUMNS} FROM jobs j WHERE j.id = ?`, [id || 0]);
    if (row && (isOffice(req.user) || (await isOnTeam(id, req.user.id)))) return row;
    res.status(404).json({ error: 'Job not found.' });
    return null;
}

async function isOnTeam(jobId, userId) {
    const [[r]] = await pool.query('SELECT 1 AS ok FROM job_drivers WHERE job_id = ? AND user_id = ?', [jobId, userId]);
    return Boolean(r);
}

/** Jobul arhivat nu se mai modifică (doar biroul îl poate redeschide). */
export function ensureEditable(row, res) {
    if (row.status === 'archived') {
        res.status(409).json({ error: 'This job is archived. The office can reopen it.' });
        return false;
    }
    return true;
}

/** Inventarul de la preluare nu se mai schimbă după ce clientul l-a semnat. */
async function ensureInventoryOpen(row, res) {
    if (!ensureEditable(row, res)) return false;
    const [[signed]] = await pool.query("SELECT 1 AS ok FROM job_signatures WHERE job_id = ? AND kind = 'pickup_customer'", [row.id]);
    if (signed) {
        res.status(409).json({ error: 'The pickup inventory is already signed and can no longer be changed.' });
        return false;
    }
    return true;
}

/** Prima modificare a inventarului pornește etapa Pickup / Loading. */
async function startPickup(jobId) {
    await pool.query(
        "UPDATE job_stages SET status = 'in_progress', started_at = NOW() WHERE job_id = ? AND kind = 'pickup' AND status = 'pending'",
        [jobId]
    );
}

export function firstIssue(parsed, labels = {}) {
    const issue = parsed.error.issues[0];
    const field = issue?.path?.[0];
    return labels[field] || 'Check the highlighted details.';
}

// ---------- Liste fixe ----------

router.get('/meta', async (_req, res) => {
    const [catalog] = await pool.query('SELECT id, name, room, cf, size, aliases FROM catalog_items WHERE active = 1 ORDER BY room, name');
    // Obiectele scrise de mână la joburile anterioare (care nu sunt în catalog) apar și ele în sugestii.
    const [custom] = await pool.query(
        `SELECT MIN(i.name) AS name, ROUND(AVG(i.cf) * 2) / 2 AS cf, MAX(i.size) AS size, COUNT(*) AS uses
           FROM job_items i
          WHERE i.catalog_id IS NULL AND i.voided = 0 AND i.cf > 0
            AND NOT EXISTS (SELECT 1 FROM catalog_items c WHERE c.name = i.name)
          GROUP BY LOWER(TRIM(i.name))
          ORDER BY uses DESC
          LIMIT 300`
    );
    res.json({
        serviceTypes: SERVICE_TYPES,
        moveTypes: MOVE_TYPES,
        vehicleTypes: VEHICLE_TYPES,
        stages: STAGES,
        conditionCodes: CONDITION_CODES,
        materials: MATERIALS,
        lbsPerCf: LBS_PER_CF,
        pickupAgreement: (await getSettings()).pickupAgreement,
        catalog: [
            ...catalog.map((c) => ({ ...c, cf: Number(c.cf), aliases: c.aliases || '' })),
            ...custom.map((c, i) => ({ id: `custom-${i}`, custom: true, name: c.name, room: 'Used before', cf: Number(c.cf), size: c.size, aliases: '' }))
        ]
    });
});

/** Șoferii activi, pentru atribuire (doar biroul). */
/** Sugestii de adrese pentru Pickup / Delivery / Warehouse (registrul oficial al SUA + OpenStreetMap). */
const geocodeLimiter = rateLimit({ windowMs: 60 * 1000, limit: 60, standardHeaders: 'draft-7', legacyHeaders: false });
router.get('/geocode', geocodeLimiter, async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 200) : '';
    if (q.length < 3) return res.json({ results: [] });
    try {
        res.json({ results: await searchAddresses(q) });
    } catch (err) {
        console.warn(`[inventory] Căutarea de adrese a eșuat: ${err.message}`);
        res.status(503).json({ error: 'Address search is unavailable right now. You can type the address.' });
    }
});

router.get('/drivers', async (req, res) => {
    if (!isOffice(req.user)) return res.status(403).json({ error: 'Office access only.' });
    const [rows] = await pool.query("SELECT id, full_name, phone FROM users WHERE role = 'driver' AND active = 1 ORDER BY full_name");
    res.json({ drivers: rows.map((r) => ({ id: r.id, fullName: r.full_name, phone: formatPhone(r.phone) })) });
});

/** Cifrele pentru dashboard-ul biroului. */
router.get('/stats', async (req, res) => {
    if (!isOffice(req.user)) return res.status(403).json({ error: 'Office access only.' });
    const [[r]] = await pool.query(
        `SELECT
            SUM(status = 'open') AS active,
            SUM(status <> 'archived' AND move_date >= DATE_FORMAT(${sqlToday()}, '%Y-%m-01')
                AND move_date < DATE_FORMAT(${sqlToday()}, '%Y-%m-01') + INTERVAL 1 MONTH) AS this_month,
            SUM(status = 'open' AND storage_in_transit = 1 AND EXISTS (
                SELECT 1 FROM job_stages a WHERE a.job_id = jobs.id AND a.kind = 'warehouse_in' AND a.status = 'done')
                AND NOT EXISTS (SELECT 1 FROM job_stages b WHERE b.job_id = jobs.id AND b.kind = 'warehouse_out' AND b.status = 'done')
            ) AS in_storage,
            SUM(status = 'completed') AS completed
           FROM jobs`
    );
    res.json({
        active: Number(r.active) || 0,
        thisMonth: Number(r.this_month) || 0,
        inStorage: Number(r.in_storage) || 0,
        completed: Number(r.completed) || 0
    });
});

// ---------- Lista joburilor ----------

router.get('/', async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 80);
    const status = ['open', 'completed', 'archived', 'all'].includes(req.query.status) ? req.query.status : 'active';
    const where = [];
    const params = [];
    if (!isOffice(req.user)) {
        where.push('j.id IN (SELECT job_id FROM job_drivers WHERE user_id = ?)');
        params.push(req.user.id);
    }
    // Active = joburile în lucru: cele terminate stau la Completed, cele arhivate la Archived
    if (status === 'active') where.push("j.status = 'open'");
    else if (status !== 'all') {
        where.push('j.status = ?');
        params.push(status);
    }
    if (q) {
        const like = `%${q.replace(/[%_\\]/g, '\\$&')}%`;
        const digits = q.replace(/\D/g, '');
        const parts = ['j.customer_name LIKE ?', 'j.request_no LIKE ?', 'j.lot_no LIKE ?', 'j.pickup_address LIKE ?', 'j.delivery_address LIKE ?'];
        params.push(like, like, like, like, like);
        if (digits.length >= 4) {
            parts.push('j.customer_phone LIKE ?');
            params.push(`%${digits}%`);
        }
        if (/^\d{1,9}$/.test(q)) {
            parts.push('j.id IN (SELECT job_id FROM job_items WHERE sticker_no = ?)');
            params.push(Number(q));
        }
        where.push(`(${parts.join(' OR ')})`);
    }
    const [rows] = await pool.query(
        `SELECT ${JOB_COLUMNS},
                (SELECT COUNT(*) FROM job_items i WHERE i.job_id = j.id AND i.voided = 0) AS item_count,
                (SELECT COALESCE(SUM(cf), 0) FROM job_items i WHERE i.job_id = j.id AND i.voided = 0) AS cf_total
           FROM jobs j
          ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
          ORDER BY (j.status = 'open') DESC, j.move_date IS NULL, j.move_date DESC, j.id DESC
          LIMIT 200`,
        params
    );
    const team = await teamOf(rows.map((r) => r.id));
    const [stageRows] = rows.length
        ? await pool.query('SELECT job_id, kind, status FROM job_stages WHERE job_id IN (?) ORDER BY position', [rows.map((r) => r.id)])
        : [[]];
    res.json({
        jobs: rows.map((r) => {
            const cf = round2(r.cf_total);
            return jobDto(r, {
                team: team.get(r.id) || [],
                stages: stageRows.filter((s) => s.job_id === r.id).map((s) => ({ kind: s.kind, label: STAGES[s.kind], status: s.status })),
                totals: { items: Number(r.item_count), cf, weight: Math.round(cf * LBS_PER_CF) }
            });
        })
    });
});

// ---------- Creare / editare job ----------

const optionalText = (max) => z.string().trim().max(max).optional().default('');

const jobSchema = z.object({
    requestNo: z.string().trim().min(1).max(40),
    lotNo: optionalText(40),
    customerName: z.string().trim().min(2).max(120),
    customerPhone: optionalText(30),
    customerPhone2: optionalText(30),
    customerEmail: z.string().trim().toLowerCase().email().max(190).optional().or(z.literal('')).default(''),
    pickupAddress: optionalText(255),
    deliveryAddress: optionalText(255),
    moveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')).default(''),
    serviceType: z.enum(SERVICE_TYPES.map((s) => s.key)),
    moveType: z.enum(MOVE_TYPES.map((m) => m.key)),
    storageInTransit: z.boolean(),
    vehicleType: z.enum(['', ...VEHICLE_TYPES.map((v) => v.key)]).default(''),
    warehouseName: optionalText(120),
    warehouseAddress: optionalText(255),
    warehouseUnit: optionalText(40),
    stickerColor: optionalText(30),
    stickerStart: z.coerce.number().int().min(1).max(999999).default(1),
    stickerType: z.enum(['qr', 'plain']).default('plain'),
    officeNotes: optionalText(2000),
    team: z
        .array(z.object({ id: z.coerce.number().int().positive(), lead: z.boolean().optional() }))
        .max(12)
        .optional()
});

const JOB_LABELS = {
    requestNo: 'Enter the Request #.',
    customerName: "Enter the customer's name.",
    customerEmail: 'Enter a valid customer email, or leave it empty.',
    moveDate: 'Pick a valid move date.',
    serviceType: 'Choose the Service Type.',
    moveType: 'Choose the Move Type.',
    storageInTransit: 'Choose Storage in Transit: Yes or No.',
    stickerStart: 'The first sticker number must be 1 or more.'
};

/** Telefoanele clientului (opționale, dar valide dacă sunt completate). */
function customerPhones(d) {
    const out = {};
    for (const key of ['customerPhone', 'customerPhone2']) {
        const digits = d[key] ? normalizePhone(d[key]) : '';
        if (digits && !validPhone(digits)) return { error: 'Enter 10-digit US phone numbers for the customer.' };
        out[key] = digits || null;
    }
    return out;
}

/** Request # unic: evită joburile create de două ori. */
async function requestTaken(requestNo, exceptId = 0) {
    const [[r]] = await pool.query('SELECT id, customer_name FROM jobs WHERE request_no = ? AND id <> ?', [requestNo, exceptId]);
    return r ? `Request #${requestNo} is already used (${r.customer_name}).` : null;
}

/** Echipa trimisă de birou: doar șoferi activi, exact un Team Lead. */
async function cleanTeam(team) {
    if (!team || !team.length) return [];
    const ids = [...new Set(team.map((t) => t.id))];
    const [rows] = await pool.query("SELECT id FROM users WHERE id IN (?) AND role = 'driver' AND active = 1", [ids]);
    const valid = new Set(rows.map((r) => r.id));
    const list = ids.filter((id) => valid.has(id)).map((id) => ({ id, lead: Boolean(team.find((t) => t.id === id)?.lead) }));
    if (list.length && !list.some((t) => t.lead)) list[0].lead = true;
    let seenLead = false;
    for (const t of list) {
        if (t.lead && seenLead) t.lead = false;
        if (t.lead) seenLead = true;
    }
    return list;
}

/** Numele șoferilor (pentru istoric). */
async function namesOf(ids) {
    if (!ids.length) return [];
    const [rows] = await pool.query('SELECT id, full_name FROM users WHERE id IN (?)', [ids]);
    return ids.map((id) => rows.find((r) => r.id === id)?.full_name || `#${id}`);
}

/** După salvarea echipei: istoric + email către șoferii nou adăugați (fără cel care a făcut schimbarea). */
async function afterTeamChange(req, jobRow, beforeIds, afterIds) {
    const added = afterIds.filter((id) => !beforeIds.includes(id));
    const removed = beforeIds.filter((id) => !afterIds.includes(id));
    if (!added.length && !removed.length) return;
    await audit(req.user.id, 'team_changed', 'job', jobRow.id, { added: await namesOf(added), removed: await namesOf(removed) });
    const toNotify = added.filter((id) => id !== req.user.id);
    try {
        const sent = await notifyAssignedDrivers(jobRow, toNotify, req.user.fullName || req.user.full_name);
        if (sent.length) await audit(req.user.id, 'driver_notified', 'job', jobRow.id, { names: sent });
    } catch (err) {
        console.error(`[inventory] Emailul către șofer nu a plecat: ${err.message}`);
    }
}

async function saveTeam(conn, jobId, team) {
    await conn.query('DELETE FROM job_drivers WHERE job_id = ?', [jobId]);
    if (team.length) await conn.query('INSERT INTO job_drivers (job_id, user_id, is_lead) VALUES ?', [team.map((t) => [jobId, t.id, t.lead ? 1 : 0])]);
}

async function createStages(conn, jobId, storage) {
    const kinds = stagesFor(storage);
    await conn.query('INSERT INTO job_stages (job_id, kind, position) VALUES ?', [kinds.map((k, i) => [jobId, k, i + 1])]);
}

const jobValues = (d, phones) => [
    d.requestNo,
    d.lotNo || null,
    d.customerName,
    phones.customerPhone,
    phones.customerPhone2,
    d.customerEmail || null,
    d.pickupAddress || null,
    d.deliveryAddress || null,
    d.moveDate || null,
    d.serviceType,
    d.moveType,
    d.storageInTransit ? 1 : 0,
    d.stickerColor || null,
    d.stickerStart,
    d.stickerType,
    d.officeNotes || null,
    // Fără Storage in Transit nu păstrăm detalii de depozit
    (d.storageInTransit && d.warehouseName) || null,
    (d.storageInTransit && d.warehouseAddress) || null,
    (d.storageInTransit && d.warehouseUnit) || null,
    d.vehicleType || null
];

router.post('/', async (req, res) => {
    const parsed = jobSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: firstIssue(parsed, JOB_LABELS) });
    const d = parsed.data;
    const phones = customerPhones(d);
    if (phones.error) return res.status(400).json({ error: phones.error });
    const dupRequest = await requestTaken(d.requestNo);
    if (dupRequest) return res.status(409).json({ error: dupRequest });

    // Șoferul care creează jobul pe teren devine Team Lead; biroul alege echipa.
    const team = isOffice(req.user) ? await cleanTeam(d.team) : [{ id: req.user.id, lead: true }];

    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const [result] = await conn.query(
            `INSERT INTO jobs (request_no, lot_no, customer_name, customer_phone, customer_phone2, customer_email, pickup_address,
                               delivery_address, move_date, service_type, move_type, storage_in_transit, sticker_color, sticker_start,
                               sticker_type, office_notes, warehouse_name, warehouse_address, warehouse_unit, vehicle_type, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [...jobValues(d, phones), req.user.id]
        );
        const jobId = result.insertId;
        await createStages(conn, jobId, d.storageInTransit);
        await saveTeam(conn, jobId, team);
        await conn.commit();
        await audit(req.user.id, 'job_created', 'job', jobId, { requestNo: d.requestNo, customer: d.customerName });
        const [[row]] = await pool.query(`SELECT ${JOB_COLUMNS} FROM jobs j WHERE j.id = ?`, [jobId]);
        if (isOffice(req.user)) await afterTeamChange(req, row, [], team.map((t) => t.id));
        res.status(201).json({ job: await fullJob(row) });
    } catch (err) {
        await conn.rollback().catch(() => {});
        throw err;
    } finally {
        conn.release();
    }
});

router.get('/:id', async (req, res) => {
    const row = await loadJob(req, res);
    if (!row) return;
    res.json({ job: await fullJob(row), canManage: isOffice(req.user) });
});

/** Istoricul jobului: cine a făcut ce și când (doar biroul). */
router.get('/:id/history', async (req, res) => {
    if (!isOffice(req.user)) return res.status(403).json({ error: 'Office access only.' });
    const row = await loadJob(req, res);
    if (!row) return;
    res.json({ history: await jobHistory(row.id) });
});

router.put('/:id', async (req, res) => {
    const row = await loadJob(req, res);
    if (!row || !ensureEditable(row, res)) return;
    const parsed = jobSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: firstIssue(parsed, JOB_LABELS) });
    const d = parsed.data;
    const phones = customerPhones(d);
    if (phones.error) return res.status(400).json({ error: phones.error });
    const dupRequest = await requestTaken(d.requestNo, row.id);
    if (dupRequest) return res.status(409).json({ error: dupRequest });

    // Storage in Transit se poate schimba doar cât timp nicio etapă nu a început.
    const storageChanged = Boolean(row.storage_in_transit) !== d.storageInTransit;
    if (storageChanged) {
        const [[started]] = await pool.query("SELECT COUNT(*) AS n FROM job_stages WHERE job_id = ? AND status <> 'pending'", [row.id]);
        if (started.n > 0) return res.status(409).json({ error: 'Storage in Transit can no longer change: a verification stage has already started.' });
    }

    const [teamRows] = await pool.query('SELECT user_id FROM job_drivers WHERE job_id = ?', [row.id]);
    const teamBefore = teamRows.map((r) => r.user_id);
    let teamAfter = teamBefore;
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        await conn.query(
            `UPDATE jobs SET request_no = ?, lot_no = ?, customer_name = ?, customer_phone = ?, customer_phone2 = ?, customer_email = ?,
                    pickup_address = ?, delivery_address = ?, move_date = ?, service_type = ?, move_type = ?, storage_in_transit = ?,
                    sticker_color = ?, sticker_start = ?, sticker_type = ?, office_notes = ?,
                    warehouse_name = ?, warehouse_address = ?, warehouse_unit = ?, vehicle_type = ?
              WHERE id = ?`,
            [...jobValues(d, phones), row.id]
        );
        if (storageChanged) {
            await conn.query('DELETE FROM job_stages WHERE job_id = ?', [row.id]);
            await createStages(conn, row.id, d.storageInTransit);
        }
        // Doar biroul schimbă echipa
        if (isOffice(req.user) && d.team) {
            const team = await cleanTeam(d.team);
            await saveTeam(conn, row.id, team);
            teamAfter = team.map((t) => t.id);
        }
        await conn.commit();
    } catch (err) {
        await conn.rollback().catch(() => {});
        throw err;
    } finally {
        conn.release();
    }
    const [[fresh]] = await pool.query(`SELECT ${JOB_COLUMNS} FROM jobs j WHERE j.id = ?`, [row.id]);
    const fields = changedFields(row, fresh);
    if (fields.length) await audit(req.user.id, 'job_updated', 'job', row.id, { fields });
    await afterTeamChange(req, fresh, teamBefore, teamAfter);
    res.json({ job: await fullJob(fresh) });
});

/** Detaliile depozitului, completate de echipă când ajunge la depozit (Warehouse Unloading). */
const warehouseSchema = z.object({ warehouseName: optionalText(120), warehouseAddress: optionalText(255), warehouseUnit: optionalText(40) });
router.put('/:id/warehouse', async (req, res) => {
    const row = await loadJob(req, res);
    if (!row || !ensureEditable(row, res)) return;
    if (!row.storage_in_transit) return res.status(409).json({ error: 'This job has no Storage in Transit.' });
    const parsed = warehouseSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Check the warehouse details.' });
    const d = parsed.data;
    await pool.query('UPDATE jobs SET warehouse_name = ?, warehouse_address = ?, warehouse_unit = ? WHERE id = ?', [
        d.warehouseName || null,
        d.warehouseAddress || null,
        d.warehouseUnit || null,
        row.id
    ]);
    await audit(req.user.id, 'warehouse_updated', 'job', row.id, d);
    res.json({ job: await fullJob(await freshRow(row.id)) });
});

/** Arhivare / redeschidere (doar biroul). */
router.post('/:id/status', async (req, res) => {
    if (!isOffice(req.user)) return res.status(403).json({ error: 'Office access only.' });
    const row = await loadJob(req, res);
    if (!row) return;
    const status = req.body?.status;
    if (!['open', 'archived'].includes(status)) return res.status(400).json({ error: 'Unknown status.' });
    // Redeschiderea unui job arhivat: revine la Completed dacă livrarea fusese încheiată, altfel la Active
    if (status === 'archived') await pool.query("UPDATE jobs SET status = 'archived' WHERE id = ?", [row.id]);
    else await pool.query("UPDATE jobs SET status = IF(completed_at IS NULL, 'open', 'completed') WHERE id = ?", [row.id]);
    await audit(req.user.id, status === 'archived' ? 'job_archived' : 'job_reopened', 'job', row.id);
    const [[fresh]] = await pool.query(`SELECT ${JOB_COLUMNS} FROM jobs j WHERE j.id = ?`, [row.id]);
    res.json({ job: await fullJob(fresh) });
});

// ---------- Obiectele din inventar ----------

const itemSchema = z.object({
    stickerNo: z.coerce.number().int().min(1).max(999999),
    name: z.string().trim().min(1).max(120),
    catalogId: z.coerce.number().int().positive().nullable().optional(),
    size: z.enum(['S', 'M', 'L', 'XL']).nullable().optional(),
    packedBy: z.enum(['PBO', 'PBC']).nullable().optional(),
    conditions: z.array(z.string()).max(20).optional().default([]),
    wrap: z.enum(['blanket', 'carton', 'crate']).nullable().optional(),
    materials: z.record(z.string(), z.coerce.number().int().min(0).max(999)).optional(),
    cf: z.coerce.number().min(0).max(9999).default(0),
    notes: z.string().trim().max(500).optional().default('')
});

const ITEM_LABELS = {
    stickerNo: 'Enter the sticker number.',
    name: 'Enter what the item is.',
    cf: 'Enter the volume in CF (0 or more).'
};

function itemValues(d) {
    const conditions = [...new Set(d.conditions.map((c) => String(c).toUpperCase()).filter((c) => CONDITION_SET.has(c)))];
    return [d.stickerNo, d.name, d.catalogId || null, d.size || null, d.packedBy || null, conditions.join(',') || null, d.wrap || null, round2(d.cf), d.notes || null];
}

/** Materialele trimise pentru obiect (doar cheile cunoscute, > 0); fără ele, cele implicite ale protecției. */
function cleanItemMaterials(d) {
    if (!d.materials) return defaultMaterials(d.wrap);
    return Object.fromEntries(
        MATERIAL_KEYS.map((k) => [k, Math.min(999, Math.max(0, Math.floor(Number(d.materials[k]) || 0)))]).filter(([, n]) => n > 0)
    );
}

/**
 * Materialele jobului se actualizează singure după obiecte: se adaugă ce folosește obiectul nou / modificat
 * și se scade ce folosea înainte (sau când e anulat). Numărul rămâne modificabil manual (+ / −) în Packing materials.
 */
async function adjustMaterials(jobId, before = {}, after = {}) {
    const keys = MATERIAL_KEYS.filter((k) => (before[k] || 0) !== (after[k] || 0));
    if (!keys.length) return;
    const [[j]] = await pool.query('SELECT materials FROM jobs WHERE id = ?', [jobId]);
    const m = parseMaterials(j?.materials);
    for (const k of keys) m[k] = Math.min(9999, Math.max(0, m[k] + (after[k] || 0) - (before[k] || 0)));
    await pool.query('UPDATE jobs SET materials = ? WHERE id = ?', [JSON.stringify(m), jobId]);
}

const freshRow = async (id) => (await pool.query(`SELECT ${JOB_COLUMNS} FROM jobs j WHERE j.id = ?`, [id]))[0][0];

async function stickerTaken(jobId, stickerNo, exceptId = 0) {
    const [[r]] = await pool.query('SELECT id, name FROM job_items WHERE job_id = ? AND sticker_no = ? AND id <> ?', [jobId, stickerNo, exceptId]);
    return r || null;
}

router.post('/:id/items', async (req, res) => {
    const row = await loadJob(req, res);
    if (!row || !(await ensureInventoryOpen(row, res))) return;
    const parsed = itemSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: firstIssue(parsed, ITEM_LABELS) });
    const d = parsed.data;
    const taken = await stickerTaken(row.id, d.stickerNo);
    if (taken) return res.status(409).json({ error: `Sticker #${d.stickerNo} is already used for “${taken.name}”.` });
    const used = cleanItemMaterials(d);
    const [result] = await pool.query(
        `INSERT INTO job_items (job_id, sticker_no, name, catalog_id, size, packed_by, conditions, wrap, cf, notes, created_by, materials)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [row.id, ...itemValues(d), req.user.id, JSON.stringify(used)]
    );
    await adjustMaterials(row.id, {}, used);
    await startPickup(row.id);
    await audit(req.user.id, 'item_added', 'job', row.id, { itemId: result.insertId, sticker: d.stickerNo, name: d.name });
    res.status(201).json({ job: await fullJob(await freshRow(row.id)) });
});

async function loadItem(row, req, res) {
    const [[item]] = await pool.query('SELECT * FROM job_items WHERE id = ? AND job_id = ?', [Number(req.params.itemId) || 0, row.id]);
    if (!item) res.status(404).json({ error: 'Item not found.' });
    return item || null;
}

router.put('/:id/items/:itemId', async (req, res) => {
    const row = await loadJob(req, res);
    if (!row || !(await ensureInventoryOpen(row, res))) return;
    const item = await loadItem(row, req, res);
    if (!item) return;
    const parsed = itemSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: firstIssue(parsed, ITEM_LABELS) });
    const d = parsed.data;
    const taken = await stickerTaken(row.id, d.stickerNo, item.id);
    if (taken) return res.status(409).json({ error: `Sticker #${d.stickerNo} is already used for “${taken.name}”.` });
    const used = cleanItemMaterials(d);
    await pool.query(
        `UPDATE job_items SET sticker_no = ?, name = ?, catalog_id = ?, size = ?, packed_by = ?, conditions = ?, wrap = ?, cf = ?, notes = ?, materials = ?
          WHERE id = ?`,
        [...itemValues(d), JSON.stringify(used), item.id]
    );
    if (!item.voided) await adjustMaterials(row.id, itemMaterials(item), used);
    await audit(req.user.id, 'item_updated', 'job', row.id, { itemId: item.id, sticker: d.stickerNo });
    res.json({ job: await fullJob(await freshRow(row.id)) });
});

/** Anulare / reactivare: obiectul anulat rămâne în listă, tăiat (nu se șterge niciodată). */
router.post('/:id/items/:itemId/void', async (req, res) => {
    const row = await loadJob(req, res);
    if (!row || !(await ensureInventoryOpen(row, res))) return;
    const item = await loadItem(row, req, res);
    if (!item) return;
    const voided = Boolean(req.body?.voided);
    await pool.query('UPDATE job_items SET voided = ? WHERE id = ?', [voided ? 1 : 0, item.id]);
    if (voided !== Boolean(item.voided)) {
        const used = itemMaterials(item);
        await adjustMaterials(row.id, voided ? used : {}, voided ? {} : used);
    }
    await audit(req.user.id, voided ? 'item_voided' : 'item_restored', 'job', row.id, { itemId: item.id, sticker: item.sticker_no });
    res.json({ job: await fullJob(await freshRow(row.id)) });
});

// ---------- Materiale ----------

router.put('/:id/materials', async (req, res) => {
    const row = await loadJob(req, res);
    if (!row || !(await ensureInventoryOpen(row, res))) return;
    const input = req.body?.materials || {};
    const clean = Object.fromEntries(MATERIAL_KEYS.map((k) => [k, Math.min(9999, Math.max(0, Math.floor(Number(input[k]) || 0)))]));
    await pool.query('UPDATE jobs SET materials = ? WHERE id = ?', [JSON.stringify(clean), row.id]);
    await startPickup(row.id);
    await audit(req.user.id, 'materials_updated', 'job', row.id, clean);
    res.json({ job: await fullJob({ ...row, materials: JSON.stringify(clean) }) });
});

// ---------- Pozele obiectelor ----------

router.post('/:id/items/:itemId/photos', rawImageBody, async (req, res) => {
    const row = await loadJob(req, res);
    if (!row || !(await ensureInventoryOpen(row, res))) return;
    const item = await loadItem(row, req, res);
    if (!item) return;
    const body = Buffer.isBuffer(req.body) ? req.body : null;
    const mime = detectImage(body);
    if (!mime) return res.status(415).json({ error: 'Only JPG, PNG or WebP photos are supported.' });
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        await conn.query('SELECT id FROM job_items WHERE id = ? FOR UPDATE', [item.id]);
        const [[{ n }]] = await conn.query('SELECT COUNT(*) AS n FROM item_photos WHERE item_id = ?', [item.id]);
        if (Number(n) >= MAX_ITEM_PHOTOS) {
            await conn.rollback();
            return res.status(409).json({ error: `Up to ${MAX_ITEM_PHOTOS} photos per item.` });
        }
        await conn.query('INSERT INTO item_photos (job_id, item_id, mime, size_bytes, data, created_by) VALUES (?, ?, ?, ?, ?, ?)', [
            row.id,
            item.id,
            mime,
            body.length,
            body,
            req.user.id
        ]);
        await conn.commit();
    } catch (err) {
        await conn.rollback().catch(() => {});
        throw err;
    } finally {
        conn.release();
    }
    await startPickup(row.id);
    await audit(req.user.id, 'photo_added', 'job', row.id, { itemId: item.id, sticker: item.sticker_no });
    res.status(201).json({ job: await fullJob(row) });
});

router.get('/:id/photos/:photoId', async (req, res) => {
    const row = await loadJob(req, res);
    if (!row) return;
    const [[photo]] = await pool.query('SELECT mime, data FROM item_photos WHERE id = ? AND job_id = ?', [Number(req.params.photoId) || 0, row.id]);
    if (!photo) return res.status(404).json({ error: 'Photo not found.' });
    res.set({ 'Content-Type': photo.mime, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
    res.send(photo.data);
});

router.delete('/:id/photos/:photoId', async (req, res) => {
    const row = await loadJob(req, res);
    if (!row || !(await ensureInventoryOpen(row, res))) return;
    const [result] = await pool.query('DELETE FROM item_photos WHERE id = ? AND job_id = ?', [Number(req.params.photoId) || 0, row.id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Photo not found.' });
    await audit(req.user.id, 'photo_deleted', 'job', row.id, { photoId: Number(req.params.photoId) });
    res.json({ job: await fullJob(row) });
});

// ---------- Semnăturile de la preluare ----------

const pickupSignSchema = z.object({
    customerName: z.string().trim().min(2).max(120),
    customerSignature: z.string().max(800000),
    carrierName: z.string().trim().min(2).max(120),
    carrierSignature: z.string().max(800000),
    accepted: z.literal(true)
});

/** Clientul și șoferul semnează inventarul de la preluare (amândoi, deodată). Inventarul se blochează. */
router.post('/:id/sign-pickup', async (req, res) => {
    const row = await loadJob(req, res);
    if (!row || !(await ensureInventoryOpen(row, res))) return;
    const parsed = pickupSignSchema.safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({
            error: firstIssue(parsed, {
                customerName: "Enter the customer's name.",
                carrierName: "Enter the driver's name.",
                accepted: 'The customer must agree to the inventory.'
            })
        });
    const d = parsed.data;
    const customerImg = parseSignature(d.customerSignature);
    const carrierImg = parseSignature(d.carrierSignature);
    if (!customerImg || !carrierImg) return res.status(400).json({ error: 'Both signatures are required.' });
    const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM job_items WHERE job_id = ? AND voided = 0', [row.id]);
    if (!Number(n)) return res.status(400).json({ error: 'Add at least one item before signing.' });

    const ip = req.ip || null;
    const ua = String(req.get('user-agent') || '').slice(0, 255);
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        await conn.query(
            `INSERT INTO job_signatures (job_id, kind, signer_name, image, agreement, user_id, ip, user_agent) VALUES
             (?, 'pickup_customer', ?, ?, ?, ?, ?, ?), (?, 'pickup_carrier', ?, ?, NULL, ?, ?, ?)`,
            [row.id, d.customerName, customerImg, (await getSettings()).pickupAgreement, req.user.id, ip, ua, row.id, d.carrierName, carrierImg, req.user.id, ip, ua]
        );
        await conn.query(
            "UPDATE job_stages SET status = 'done', started_at = COALESCE(started_at, NOW()), completed_at = NOW() WHERE job_id = ? AND kind = 'pickup'",
            [row.id]
        );
        await conn.commit();
    } catch (err) {
        await conn.rollback().catch(() => {});
        if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'The pickup inventory is already signed.' });
        throw err;
    } finally {
        conn.release();
    }
    await audit(req.user.id, 'pickup_signed', 'job', row.id, { customer: d.customerName, carrier: d.carrierName });
    res.json({ job: await fullJob(row) });
    notifyCustomer(row.id, 'pickup', req.user.id);
});

router.get('/:id/signatures/:kind', async (req, res) => {
    const row = await loadJob(req, res);
    if (!row) return;
    if (!SIGNATURE_KINDS.includes(req.params.kind)) return res.status(404).end();
    const [[sig]] = await pool.query('SELECT image FROM job_signatures WHERE job_id = ? AND kind = ?', [row.id, req.params.kind]);
    if (!sig) return res.status(404).end();
    res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=86400' });
    res.send(sig.image);
});

// ---------- PDF-ul de inventar ----------

router.get('/:id/inventory.pdf', async (req, res) => {
    const row = await loadJob(req, res);
    if (!row) return;
    const pdf = await inventoryPdfFor(row);
    res.set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': `${req.query.download ? 'attachment' : 'inline'}; filename="${pdf.filename}"`,
        'Cache-Control': 'private, no-store'
    });
    res.send(pdf.buffer);
});

// ---------- Linkul clientului ----------

/** Adresa paginii clientului (fără cont). */
router.get('/:id/customer-link', async (req, res) => {
    const row = await loadJob(req, res);
    if (!row) return;
    res.json({ url: customerUrl(await ensureToken(row.id)), email: row.customer_email || '', phone: formatPhone(row.customer_phone) || '' });
});

/**
 * Trimite clientului linkul, la cerere: pe email (cu PDF-urile atașate) sau prin SMS din telefonul șoferului
 * (aplicația deschide Mesajele cu textul gata scris; aici doar se notează în istoric).
 */
router.post('/:id/send-link', async (req, res) => {
    const row = await loadJob(req, res);
    if (!row) return;
    const channel = req.body?.channel;
    if (!['email', 'sms'].includes(channel)) return res.status(400).json({ error: 'Choose email or SMS.' });
    const url = customerUrl(await ensureToken(row.id));
    if (channel === 'sms') {
        await audit(req.user.id, 'link_sent_sms', 'job', row.id);
        return res.json({ ok: true });
    }
    const email = String(req.body?.email || row.customer_email || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email for the customer.' });
    if (!mailEnabled) return res.status(503).json({ error: 'Email is not set up yet. Send the link by SMS instead.' });
    const delivered = row.status === 'completed';
    const attachments = [];
    const inv = await inventoryPdfFor(row, { withPhotos: false });
    attachments.push({ filename: inv.filename, content: inv.buffer });
    if (delivered) {
        const rep = await stagePdfFor(row, 'delivery');
        if (rep) attachments.push({ filename: rep.filename, content: rep.buffer });
    }
    // Peste limita serverelor de email: doar linkul (PDF-urile sunt pe pagina clientului)
    if (attachments.reduce((n, a) => n + a.content.length, 0) > MAX_ATTACH_BYTES) attachments.length = 0;
    const first = esc(row.customer_name.split(' ')[0]);
    const ok = await sendMail({
        to: email,
        subject: delivered ? `Your RELOQ delivery report · Request #${row.request_no}` : `Your RELOQ moving inventory · Request #${row.request_no}`,
        html: layout({
            title: delivered ? 'Your delivery report' : 'Your moving inventory',
            intro: delivered
                ? `Hi ${first}, thank you for moving with RELOQ. Your delivery report and inventory are attached. You can also see them online, and tell us how we did.`
                : `Hi ${first}, here is the inventory of your items, signed at pickup. Keep it until delivery: every sticker will be checked again when your items arrive.`,
            buttonUrl: url,
            buttonText: delivered ? 'View report & leave feedback' : 'View your inventory',
            footer: 'Questions? Call RELOQ at (508) 816-7230.'
        }),
        attachments
    });
    if (!ok) return res.status(502).json({ error: 'The email could not be sent. Try again or send it by SMS.' });
    if (!row.customer_email) await pool.query('UPDATE jobs SET customer_email = ? WHERE id = ?', [email, row.id]);
    await audit(req.user.id, 'link_sent_email', 'job', row.id, { email });
    res.json({ ok: true });
});

export default router;
