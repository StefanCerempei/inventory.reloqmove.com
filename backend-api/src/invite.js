// Invitația prin email: persoana adăugată de birou își alege singură parola (link valabil 7 zile).
import crypto from 'node:crypto';
import { pool } from './db.js';
import { config } from './config.js';
import { sendMail, layout, esc, mailEnabled } from './mailer.js';

export const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');

/** Creează un link de setare a parolei și îl trimite pe email. Întoarce true dacă emailul a plecat. */
export async function sendInvite(user, invitedBy) {
    if (!user.email || !config.appUrl || !mailEnabled) return false;
    const token = crypto.randomBytes(32).toString('base64url');
    // Linkurile vechi nefolosite ale acestei persoane nu mai sunt valabile
    await pool.query('UPDATE password_resets SET used_at = UTC_TIMESTAMP() WHERE user_id = ? AND used_at IS NULL', [user.id]);
    await pool.query('INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, UTC_TIMESTAMP() + INTERVAL 7 DAY)', [
        user.id,
        hashToken(token)
    ]);
    const url = `${config.appUrl}/reset-password?token=${token}&invite=1`;
    const first = esc(user.full_name.split(' ')[0]);
    const driver = user.role === 'driver';
    await sendMail({
        to: user.email,
        subject: 'Your RELOQ Inventory account',
        html: layout({
            title: 'Welcome to RELOQ Inventory',
            intro: `Hi ${first}, ${esc(invitedBy || 'RELOQ')} added you to RELOQ Inventory${
                driver ? ', the app for the job inventory and sticker scanning' : ''
            }. Tap the button to choose your password. The link is valid for 7 days.`,
            buttonUrl: url,
            buttonText: 'Choose my password',
            footer: `After that, log in at ${esc(config.appUrl)} with this email (${esc(user.email)}) and your password.${
                driver ? ' Tip: add the page to your phone’s Home Screen.' : ''
            }`
        }),
        text: `Hi ${user.full_name.split(' ')[0]}, choose your RELOQ Inventory password (valid for 7 days): ${url}`
    });
    return true;
}
