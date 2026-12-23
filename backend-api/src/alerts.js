// Linkul clientului și emailurile automate (alerte pentru birou, linkul trimis clientului).
import crypto from 'node:crypto';
import { pool } from './db.js';
import { config } from './config.js';
import { layout, sendMail, esc } from './mailer.js';
import { alertRecipients } from './settings.js';

/** Tokenul linkului public al jobului (creat la prima nevoie). */
export async function ensureToken(jobId) {
    const [[r]] = await pool.query('SELECT public_token FROM jobs WHERE id = ?', [jobId]);
    if (r?.public_token) return r.public_token;
    const token = crypto.randomBytes(24).toString('base64url').slice(0, 32);
    await pool.query('UPDATE jobs SET public_token = ? WHERE id = ? AND public_token IS NULL', [token, jobId]);
    const [[again]] = await pool.query('SELECT public_token FROM jobs WHERE id = ?', [jobId]);
    return again.public_token;
}

const base = () => config.appUrl || '';
export const customerUrl = (token) => `${base()}/c/${token}`;
export const jobUrl = (jobId) => `${base()}/jobs/${jobId}`;

/** Email către birou. Nu blochează niciodată acțiunea care l-a declanșat. */
export async function alertOffice({ subject, title, intro, jobId, attachments }) {
    try {
        const to = await alertRecipients();
        if (!to.length) return false;
        // Peste ~15 MB serverul de email ar refuza mesajul: trimitem alerta fără atașament (PDF-ul e în aplicație)
        if (attachments && attachments.reduce((n, a) => n + (a.content?.length || 0), 0) > 15 * 1024 * 1024) attachments = undefined;
        return await sendMail({
            to,
            subject,
            html: layout({ title, intro, buttonUrl: jobId ? jobUrl(jobId) : undefined, buttonText: 'Open the job' }),
            attachments
        });
    } catch (err) {
        console.error('[inventory] Alerta nu a putut fi trimisă:', err.message);
        return false;
    }
}

export { esc };
