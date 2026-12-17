// Setările biroului (citire: birou; modificare: administrator) și catalogul de obiecte (birou).
import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { requireOffice, requireAdmin, audit } from '../auth.js';
import { getSettings, saveSettings } from '../settings.js';

const router = Router();

router.get('/settings', requireOffice, async (_req, res) => res.json({ settings: await getSettings() }));

const url = z.string().trim().max(500).refine((v) => v === '' || /^https:\/\/\S+$/.test(v), 'Links must start with https://');
const settingsSchema = z.object({
    googleReviewUrl: url,
    yelpReviewUrl: url,
    alertEmails: z.string().trim().max(1000),
    linkDays: z.coerce.number().int().min(1).max(3650),
    storageAlertDays: z.coerce.number().int().min(1).max(180),
    pickupAgreement: z.string().trim().min(20).max(3000),
    deliveryAgreement: z.string().trim().min(20).max(3000)
});

router.put('/settings', requireAdmin, async (req, res) => {
    const parsed = settingsSchema.safeParse(req.body);
    if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const field = issue?.path?.[0];
        const msg =
            field === 'googleReviewUrl' || field === 'yelpReviewUrl'
                ? 'Review links must start with https://'
                : field === 'pickupAgreement' || field === 'deliveryAgreement'
                  ? 'The agreement texts need at least 20 characters.'
                  : field === 'linkDays'
                    ? 'Link validity must be between 1 and 3650 days.'
                    : field === 'storageAlertDays'
                      ? 'The storage alert must be between 1 and 180 days.'
                      : 'Check the settings.';
        return res.status(400).json({ error: msg });
    }
    const bad = parsed.data.alertEmails
        .split(/[,;\s]+/)
        .filter(Boolean)
        .find((e) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
    if (bad) return res.status(400).json({ error: `“${bad}” is not a valid email.` });
    const settings = await saveSettings(parsed.data);
    await audit(req.user.id, 'settings_updated', 'settings', null);
    res.json({ settings });
});

// ---------- Catalogul ----------

router.get('/catalog', requireOffice, async (_req, res) => {
    const [rows] = await pool.query('SELECT id, name, room, cf, size, active FROM catalog_items ORDER BY active DESC, room, name');
    res.json({ items: rows.map((r) => ({ ...r, cf: Number(r.cf), active: Boolean(r.active) })) });
});

const catalogSchema = z.object({
    name: z.string().trim().min(2).max(120),
    room: z.string().trim().max(40).optional().default(''),
    cf: z.coerce.number().min(0).max(9999),
    size: z.enum(['S', 'M', 'L', 'XL']).nullable().optional(),
    active: z.boolean().optional().default(true)
});

async function saveCatalog(req, res, id) {
    const parsed = catalogSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Enter a name and a volume (CF).' });
    const d = parsed.data;
    const [[dup]] = await pool.query('SELECT id FROM catalog_items WHERE name = ? AND id <> ?', [d.name, id || 0]);
    if (dup) return res.status(409).json({ error: 'An item with this name already exists.' });
    const values = [d.name, d.room || null, d.cf, d.size || null, d.active ? 1 : 0];
    if (id) {
        const [r] = await pool.query('UPDATE catalog_items SET name = ?, room = ?, cf = ?, size = ?, active = ? WHERE id = ?', [...values, id]);
        if (!r.affectedRows) return res.status(404).json({ error: 'Item not found.' });
    } else {
        await pool.query('INSERT INTO catalog_items (name, room, cf, size, active) VALUES (?, ?, ?, ?, ?)', values);
    }
    await audit(req.user.id, id ? 'catalog_updated' : 'catalog_added', 'catalog', id || null, { name: d.name, cf: d.cf });
    res.json({ ok: true });
}

router.post('/catalog', requireOffice, (req, res) => saveCatalog(req, res, 0));
router.put('/catalog/:id', requireOffice, (req, res) => saveCatalog(req, res, Number(req.params.id) || -1));

export default router;
