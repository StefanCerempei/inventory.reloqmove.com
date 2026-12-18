// Logarea: birou (administrator / dispecer) cu email + parolă, șofer cu telefon + parolă.
import { Router } from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { pool } from '../db.js';
import { config } from '../config.js';
import { setSessionCookie, clearSessionCookie, publicUser, normalizePhone, audit } from '../auth.js';
import { sendMail, layout, esc } from '../mailer.js';
import { hashToken } from '../invite.js';

const router = Router();
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false });
const resetLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 8, standardHeaders: 'draft-7', legacyHeaders: false });

// Hash fals: comparația durează la fel și când contul nu există (nu se poate ghici cine are cont)
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);
const WRONG = 'Wrong login or password.';

async function finishLogin(res, row) {
    await pool.query('UPDATE users SET last_login_at = UTC_TIMESTAMP() WHERE id = ?', [row.id]);
    setSessionCookie(res, row);
    res.json({ user: publicUser(row) });
}

/** POST /api/auth/login { email, password } — oricine are email (birou și șoferii adăugați cu email). */
router.post('/login', loginLimiter, async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const [rows] = await pool.query('SELECT * FROM users WHERE email = ?', [email]);
    const row = rows[0];
    const ok = await bcrypt.compare(password, row?.password_hash || DUMMY_HASH);
    if (!row || !ok) return res.status(401).json({ error: WRONG });
    if (!row.active) return res.status(403).json({ error: 'This account is disabled. Contact the administrator.' });
    await finishLogin(res, row);
});

/** POST /api/auth/driver-login { phone, password } — șoferi. */
router.post('/driver-login', loginLimiter, async (req, res) => {
    const phone = normalizePhone(req.body?.phone);
    const password = String(req.body?.password || '');
    const [rows] = await pool.query("SELECT * FROM users WHERE phone = ? AND role = 'driver'", [phone]);
    const row = rows[0];
    const ok = await bcrypt.compare(password, row?.password_hash || DUMMY_HASH);
    if (!row || !ok) return res.status(401).json({ error: 'Wrong phone number or password.' });
    if (!row.active) return res.status(403).json({ error: 'This account is disabled. Contact the office.' });
    await finishLogin(res, row);
});

router.post('/logout', (_req, res) => {
    clearSessionCookie(res);
    res.json({ ok: true });
});

router.get('/me', (req, res) => res.json({ user: req.user || null }));

/** POST /api/auth/change-password { currentPassword, newPassword } — oricine e logat. */
router.post('/change-password', loginLimiter, async (req, res) => {
    if (!req.user) return res.status(401).json({ error: 'Please log in first.' });
    const next = String(req.body?.newPassword || '');
    if (next.length < 8) return res.status(400).json({ error: 'The new password needs at least 8 characters.' });
    const [[row]] = await pool.query('SELECT * FROM users WHERE id = ?', [req.user.id]);
    if (!(await bcrypt.compare(String(req.body?.currentPassword || ''), row.password_hash))) {
        return res.status(400).json({ error: 'The current password is not correct.' });
    }
    await pool.query('UPDATE users SET password_hash = ?, session_version = session_version + 1 WHERE id = ?', [await bcrypt.hash(next, 12), row.id]);
    await audit(row.id, 'password_changed', 'user', row.id);
    const [[fresh]] = await pool.query('SELECT * FROM users WHERE id = ?', [row.id]);
    setSessionCookie(res, fresh); // sesiunea de pe acest telefon rămâne, celelalte se închid
    res.json({ ok: true });
});


/**
 * POST /api/auth/forgot-password { email } — orice cont cu email (șoferii fără email: prin birou).
 * Răspunsul e același dacă emailul există sau nu.
 */
router.post('/forgot-password', resetLimiter, async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const [rows] = await pool.query('SELECT * FROM users WHERE email = ? AND active = 1', [email]);
    const row = rows[0];
    if (row && config.appUrl) {
        const token = crypto.randomBytes(32).toString('base64url');
        await pool.query('INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, UTC_TIMESTAMP() + INTERVAL 1 HOUR)', [
            row.id,
            hashToken(token)
        ]);
        const url = `${config.appUrl}/reset-password?token=${token}`;
        await sendMail({
            to: row.email,
            subject: 'Reset your RELOQ Inventory password',
            html: layout({
                title: 'Reset your password',
                intro: `Hi ${esc(row.full_name.split(' ')[0])}, tap the button below to choose a new password for RELOQ Inventory. The link is valid for 1 hour.`,
                buttonUrl: url,
                buttonText: 'Choose a new password',
                footer: 'If you did not ask for this, you can ignore this email: your password stays the same.'
            }),
            text: `Reset your RELOQ Inventory password (valid for 1 hour): ${url}`
        });
    }
    res.json({ ok: true });
});

const resetSchema = z.object({ token: z.string().min(20).max(200), password: z.string().min(8).max(200) });

/** POST /api/auth/reset-password { token, password } */
router.post('/reset-password', resetLimiter, async (req, res) => {
    const parsed = resetSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'The new password needs at least 8 characters.' });
    const [rows] = await pool.query(
        'SELECT r.id, r.user_id FROM password_resets r WHERE r.token_hash = ? AND r.used_at IS NULL AND r.expires_at > UTC_TIMESTAMP()',
        [hashToken(parsed.data.token)]
    );
    const reset = rows[0];
    if (!reset) return res.status(400).json({ error: 'This link has expired or was already used. Ask for a new one.' });
    await pool.query('UPDATE password_resets SET used_at = UTC_TIMESTAMP() WHERE id = ?', [reset.id]);
    await pool.query('UPDATE users SET password_hash = ?, session_version = session_version + 1 WHERE id = ?', [
        await bcrypt.hash(parsed.data.password, 12),
        reset.user_id
    ]);
    await audit(reset.user_id, 'password_reset', 'user', reset.user_id);
    // Parola e aleasă: intră direct în aplicație (și din invitație).
    const [[fresh]] = await pool.query('SELECT * FROM users WHERE id = ?', [reset.user_id]);
    if (!fresh.active) return res.json({ ok: true, user: null });
    await finishLogin(res, fresh);
});

export default router;
