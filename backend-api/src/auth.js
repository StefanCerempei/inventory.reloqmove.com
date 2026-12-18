import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { pool } from './db.js';

export const SESSION_COOKIE = 'reloq_inv_session';

/** Numărul de telefon păstrat doar ca cifre (SUA: fără prefixul 1). „(508) 555-0142” → „5085550142”. */
export function normalizePhone(value) {
    let digits = String(value || '').replace(/\D/g, '');
    if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
    return digits;
}
export const validPhone = (digits) => /^\d{10}$/.test(digits);
export const formatPhone = (digits) =>
    digits && digits.length === 10 ? `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}` : digits || null;

/** `sessionVersion` crește la resetarea parolei sau la dezactivare: sesiunile vechi nu mai sunt valabile. */
export function setSessionCookie(res, user) {
    const token = jwt.sign({ sub: String(user.id), sv: user.session_version ?? 0 }, config.jwtSecret, {
        expiresIn: `${config.sessionDays}d`
    });
    res.cookie(SESSION_COOKIE, token, {
        httpOnly: true,
        secure: config.isProduction,
        sameSite: 'lax',
        maxAge: config.sessionDays * 24 * 60 * 60 * 1000,
        path: '/'
    });
}

export function clearSessionCookie(res) {
    res.clearCookie(SESSION_COOKIE, { httpOnly: true, secure: config.isProduction, sameSite: 'lax', path: '/' });
}

export function publicUser(row) {
    return {
        id: row.id,
        role: row.role,
        fullName: row.full_name,
        email: row.email,
        phone: formatPhone(row.phone),
        active: Boolean(row.active),
        lastLoginAt: row.last_login_at ? new Date(row.last_login_at).toISOString() : null,
        createdAt: row.created_at ? new Date(row.created_at).toISOString() : null
    };
}

/** Atașează req.user dacă sesiunea e validă (citit din DB la fiecare cerere: un cont dezactivat pierde accesul imediat). */
export async function loadUser(req, _res, next) {
    const token = req.cookies?.[SESSION_COOKIE];
    if (!token || !config.jwtSecret) return next();
    try {
        const payload = jwt.verify(token, config.jwtSecret);
        const [rows] = await pool.query('SELECT * FROM users WHERE id = ?', [Number(payload.sub)]);
        const row = rows[0];
        if (row && row.active && (payload.sv ?? 0) === row.session_version) req.user = publicUser(row);
    } catch {
        // token invalid sau expirat
    }
    next();
}

export function requireAuth(req, res, next) {
    if (!req.user) return res.status(401).json({ error: 'Please log in first.' });
    next();
}

/** Biroul: administrator sau dispecer. */
export function requireOffice(req, res, next) {
    if (!req.user) return res.status(401).json({ error: 'Please log in first.' });
    if (!['admin', 'developer', 'dispatcher'].includes(req.user.role)) return res.status(403).json({ error: 'Office access only.' });
    next();
}

export function requireAdmin(req, res, next) {
    if (!req.user) return res.status(401).json({ error: 'Please log in first.' });
    if (req.user.role !== 'admin' && req.user.role !== 'developer') return res.status(403).json({ error: 'Administrator access only.' });
    next();
}

/** Jurnalul de acțiuni. */
export async function audit(userId, action, entity, entityId, details = null) {
    await pool.query('INSERT INTO audit_log (user_id, action, entity, entity_id, details) VALUES (?, ?, ?, ?, ?)', [
        userId ?? null,
        action,
        entity,
        entityId == null ? null : String(entityId),
        details ? JSON.stringify(details) : null
    ]);
}
