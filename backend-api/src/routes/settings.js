// Setările biroului (citire: birou; modificare: administrator).
import { Router } from 'express';
import { z } from 'zod';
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

export default router;
