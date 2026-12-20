import nodemailer from 'nodemailer';
import { config } from './config.js';

// Emailurile pleacă de pe orders@reloqmove.com (SMTP_USER / MAIL_FROM).
const { host, port, user, pass } = config.smtp;
export const mailEnabled = Boolean(host && user && pass);

const transporter = mailEnabled
    ? nodemailer.createTransport({ host, port, secure: port === 465, auth: { user, pass } })
    : null;

// La pornire: spunem clar în loguri (Hostinger → Node.js → Logs) dacă emailul merge și, dacă nu, de ce
if (!mailEnabled) {
    const missing = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'].filter((k) => !process.env[k]?.trim());
    console.warn(`[inventory] Email dezactivat: lipsesc ${missing.join(', ')} (hPanel → Node.js → Environment variables).`);
} else {
    transporter
        .verify()
        .then(() => console.log(`[inventory] Email pregătit: ${user} prin ${host}:${port}.`))
        .catch((err) => console.error(`[inventory] Emailul NU merge (${err.code || ''} ${err.message}). ${mailHint(err)}`));
}

/** Explicația pentru cele mai dese erori SMTP. */
function mailHint(err) {
    if (err.code === 'EAUTH' || err.responseCode === 535) {
        return /gmail/i.test(host)
            ? 'Gmail refuză parola: pune în SMTP_PASS un App Password (Google Account → Security → 2-Step Verification → App passwords), nu parola obișnuită.'
            : 'Utilizatorul sau parola căsuței de email sunt greșite (SMTP_USER / SMTP_PASS).';
    }
    if (['ETIMEDOUT', 'ECONNECTION', 'ESOCKET', 'ECONNREFUSED'].includes(err.code)) return 'Serverul SMTP nu răspunde: verifică SMTP_HOST și SMTP_PORT (465 cu SSL sau 587).';
    if (err.code === 'EENVELOPE' || err.responseCode === 553) return 'Adresa din MAIL_FROM trebuie să fie aceeași căsuță ca SMTP_USER (sau un alias al ei).';
    return '';
}

const from = () => config.mailFrom || (user ? `RELOQ Moving Services <${user}>` : undefined);

const esc = (v) =>
    String(v ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

/** Șablonul simplu cu identitatea RELOQ. */
export function layout({ title, intro, buttonUrl, buttonText, footer = '' }) {
    const logo = config.appUrl ? `<img src="${config.appUrl}/email-logo.png" alt="RELOQ" height="28" style="display:block;margin:0 0 24px">` : '';
    const button = buttonUrl
        ? `<p style="margin:24px 0"><a href="${esc(buttonUrl)}" style="display:inline-block;background:#de2f27;color:#fff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:10px">${esc(buttonText)}</a></p>`
        : '';
    return `<!doctype html><html><body style="margin:0;background:#f3f5f8;font-family:Arial,sans-serif;color:#111827">
<div style="max-width:560px;margin:0 auto;padding:32px 20px"><div style="background:#fff;border-radius:14px;padding:28px">
${logo}<h1 style="font-size:20px;margin:0 0 12px">${esc(title)}</h1>
<p style="font-size:15px;line-height:1.6;margin:0">${intro}</p>${button}
${footer ? `<p style="font-size:13px;line-height:1.55;color:#6b7280;margin:0">${footer}</p>` : ''}
</div><p style="font-size:12px;color:#9ca3af;text-align:center;margin:16px 0 0">RELOQ Moving Services LLC · reloqmove.com</p></div></body></html>`;
}

export async function sendMail({ to, subject, html, text, attachments, replyTo }) {
    if (!transporter || !to || (Array.isArray(to) && !to.length)) return false;
    try {
        await transporter.sendMail({ from: from(), to, subject, html, text, attachments, replyTo });
        return true;
    } catch (err) {
        console.error(`[inventory] Emailul nu a putut fi trimis (${err.code || ''} ${err.message}). ${mailHint(err)}`);
        return false;
    }
}

export { esc };
