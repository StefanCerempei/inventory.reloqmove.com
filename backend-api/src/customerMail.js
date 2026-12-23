// Emailurile automate către client, la fiecare pas al mutării (dacă jobul are emailul clientului
// și opțiunea e pornită în Settings). Se trimit după răspuns, ca echipa să nu aștepte.
import { pool } from './db.js';
import { audit } from './auth.js';
import { layout, sendMail, mailEnabled, esc } from './mailer.js';
import { getSettings } from './settings.js';
import { ensureToken, customerUrl } from './alerts.js';
import { inventoryPdfFor, stagePdfFor } from './documents.js';

export const CUSTOMER_STEPS = {
    pickup: 'Items picked up',
    warehouse_in: 'Items in storage',
    warehouse_out: 'Items out for delivery',
    delivery: 'Items delivered'
};

const PHONE = '(508) 816-7230';
export const MAX_ATTACH_BYTES = 15 * 1024 * 1024;

/** Textul fiecărui pas. `storage` = jobul trece prin depozit. */
function content(step, row, storage) {
    const first = esc(String(row.customer_name || '').split(' ')[0] || 'there');
    const ref = `Request #${row.request_no}`;
    switch (step) {
        case 'pickup':
            return {
                subject: `Your items are loaded · ${ref}`,
                title: 'Your items are loaded',
                intro: storage
                    ? `Hi ${first}, our team has loaded your items and you signed the inventory. They are now on the way to RELOQ's secure storage. Your signed inventory is attached: every sticker will be checked again at each step.`
                    : `Hi ${first}, our team has loaded your items and you signed the inventory. They are now on the way to your new address. Your signed inventory is attached: every sticker will be checked again at delivery.`,
                button: 'Follow your move'
            };
        case 'warehouse_in':
            return {
                subject: `Your items are safely in storage · ${ref}`,
                title: 'Your items are in storage',
                intro: `Hi ${first}, your items arrived at RELOQ's secure storage. Each sticker was checked as it came off the truck. We'll let you know when they leave for delivery.`,
                button: 'Follow your move'
            };
        case 'warehouse_out':
            return {
                subject: `Your items are on the way · ${ref}`,
                title: 'Your items are on the way',
                intro: `Hi ${first}, your items were loaded from storage and are heading to your new address. Each sticker was checked as it went onto the truck.`,
                button: 'Follow your move'
            };
        case 'delivery':
            return {
                subject: `Your items were delivered · ${ref}`,
                title: 'Your items were delivered',
                intro: `Hi ${first}, thank you for moving with RELOQ. Your delivery report and inventory are attached. You can also see them online, and tell us how we did.`,
                button: 'View report & leave feedback'
            };
        default:
            return null;
    }
}

/**
 * Trimite emailul pasului `step` pentru jobul `jobId`. Nu aruncă niciodată (nu blochează acțiunea echipei).
 * Fiecare pas se trimite o singură dată pe job.
 */
export async function notifyCustomer(jobId, step, userId = null) {
    try {
        if (!mailEnabled || !CUSTOMER_STEPS[step]) return false;
        if ((await getSettings()).customerEmails === '0') return false;
        const [[row]] = await pool.query("SELECT j.*, DATE_FORMAT(j.move_date, '%Y-%m-%d') AS move_day FROM jobs j WHERE j.id = ?", [jobId]);
        const email = String(row?.customer_email || '').trim();
        if (!row || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return false;
        const [[sent]] = await pool.query(
            "SELECT 1 AS ok FROM audit_log WHERE entity = 'job' AND entity_id = ? AND action = 'customer_emailed' AND details LIKE ? LIMIT 1",
            [String(jobId), `%"step":"${step}"%`]
        );
        if (sent) return false;
        const [[{ storage }]] = await pool.query("SELECT COUNT(*) AS storage FROM job_stages WHERE job_id = ? AND kind = 'warehouse_in'", [jobId]);
        const c = content(step, row, Number(storage) > 0);
        const attachments = [];
        if (step === 'pickup' || step === 'delivery') {
            if (step === 'delivery') {
                const rep = await stagePdfFor(row, 'delivery').catch(() => null);
                if (rep) attachments.push({ filename: rep.filename, content: rep.buffer });
            }
            const inv = await inventoryPdfFor(row, { withPhotos: false }).catch(() => null);
            if (inv) attachments.push({ filename: inv.filename, content: inv.buffer });
        }
        // Serverele de email refuză mesajele mari (~20–25 MB): peste limită trimitem doar linkul
        const size = attachments.reduce((n, a) => n + a.content.length, 0);
        if (size > MAX_ATTACH_BYTES) attachments.length = 0;
        const ok = await sendMail({
            to: email,
            subject: c.subject,
            html: layout({
                title: c.title,
                intro: c.intro,
                buttonUrl: customerUrl(await ensureToken(jobId)),
                buttonText: c.button,
                footer: `Questions? Call RELOQ at ${PHONE}.`
            }),
            attachments: attachments.length ? attachments : undefined
        });
        if (ok) await audit(userId, 'customer_emailed', 'job', jobId, { step, email });
        return ok;
    } catch (err) {
        console.error('[inventory] Emailul către client nu a putut fi trimis:', err.message);
        return false;
    }
}
