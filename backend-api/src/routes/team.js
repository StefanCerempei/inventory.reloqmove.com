// Echipa: administratorul gestionează dispecerii și șoferii; dispecerul gestionează șoferii.
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { pool } from '../db.js';
import { requireOffice, publicUser, normalizePhone, validPhone, audit } from '../auth.js';

const router = Router();
router.use(requireOffice);

/** Ce roluri poate gestiona cel logat. */
const manageable = (user) => (user.role === 'admin' ? ['dispatcher', 'driver'] : ['driver']);

router.get('/', async (req, res) => {
    const [rows] = await pool.query("SELECT * FROM users ORDER BY active DESC, FIELD(role, 'admin', 'dispatcher', 'driver'), full_name");
    res.json({ users: rows.map(publicUser), canManage: manageable(req.user) });
});

const memberSchema = z.object({
    role: z.enum(['dispatcher', 'driver']),
    fullName: z.string().trim().min(2).max(120),
    email: z.string().trim().toLowerCase().email().max(190).optional().or(z.literal('')),
    phone: z.string().trim().max(30).optional().or(z.literal('')),
    password: z.string().min(8).max(200)
});

/** Verifică datele de login: dispecerul are nevoie de email, șoferul de telefon. Întoarce { email, phone } sau { error }. */
async function loginFields(role, emailIn, phoneIn, excludeId = 0) {
    const email = emailIn ? emailIn : null;
    const phone = phoneIn ? normalizePhone(phoneIn) : null;
    if (phone && !validPhone(phone)) return { error: 'Enter a 10-digit US phone number.' };
    if (role === 'dispatcher' && !email) return { error: 'Office accounts log in with their email: enter one.' };
    if (role === 'driver' && !phone) return { error: 'Drivers log in with their phone number: enter one.' };
    if (email) {
        const [[dup]] = await pool.query('SELECT id FROM users WHERE email = ? AND id <> ?', [email, excludeId]);
        if (dup) return { error: 'Another account already uses this email.' };
    }
    if (phone) {
        const [[dup]] = await pool.query('SELECT id FROM users WHERE phone = ? AND id <> ?', [phone, excludeId]);
        if (dup) return { error: 'Another account already uses this phone number.' };
    }
    return { email, phone };
}

router.post('/', async (req, res) => {
    const parsed = memberSchema.safeParse(req.body);
    if (!parsed.success) {
        const field = parsed.error.issues[0]?.path[0];
        const msg = field === 'password' ? 'The password needs at least 8 characters.' : field === 'email' ? 'Enter a valid email.' : 'Check the name and details.';
        return res.status(400).json({ error: msg });
    }
    const d = parsed.data;
    if (!manageable(req.user).includes(d.role)) return res.status(403).json({ error: 'Only the administrator can add office accounts.' });
    const fields = await loginFields(d.role, d.email, d.phone);
    if (fields.error) return res.status(400).json({ error: fields.error });
    const [result] = await pool.query('INSERT INTO users (role, full_name, email, phone, password_hash) VALUES (?, ?, ?, ?, ?)', [
        d.role,
        d.fullName,
        fields.email,
        fields.phone,
        await bcrypt.hash(d.password, 12)
    ]);
    await audit(req.user.id, 'user_created', 'user', result.insertId, { role: d.role, name: d.fullName });
    const [[row]] = await pool.query('SELECT * FROM users WHERE id = ?', [result.insertId]);
    res.status(201).json({ user: publicUser(row) });
});

async function loadManaged(req, res) {
    const [[row]] = await pool.query('SELECT * FROM users WHERE id = ?', [Number(req.params.id)]);
    if (!row) {
        res.status(404).json({ error: 'Account not found.' });
        return null;
    }
    if (!manageable(req.user).includes(row.role)) {
        res.status(403).json({ error: row.role === 'admin' ? 'The administrator account can only be changed by itself.' : 'Only the administrator can change office accounts.' });
        return null;
    }
    return row;
}

const editSchema = z.object({
    fullName: z.string().trim().min(2).max(120),
    email: z.string().trim().toLowerCase().email().max(190).optional().or(z.literal('')),
    phone: z.string().trim().max(30).optional().or(z.literal(''))
});

/** PATCH /api/team/:id { fullName, email, phone } — inclusiv schimbarea loginului șoferului (telefonul). */
router.patch('/:id', async (req, res) => {
    const row = await loadManaged(req, res);
    if (!row) return;
    const parsed = editSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Check the name, email and phone.' });
    const fields = await loginFields(row.role, parsed.data.email, parsed.data.phone, row.id);
    if (fields.error) return res.status(400).json({ error: fields.error });
    const loginChanged = fields.email !== row.email || fields.phone !== row.phone;
    await pool.query(`UPDATE users SET full_name = ?, email = ?, phone = ?${loginChanged ? ', session_version = session_version + 1' : ''} WHERE id = ?`, [
        parsed.data.fullName,
        fields.email,
        fields.phone,
        row.id
    ]);
    await audit(req.user.id, 'user_updated', 'user', row.id, {
        name: parsed.data.fullName,
        ...(loginChanged ? { login: { from: row.phone || row.email, to: fields.phone || fields.email } } : {})
    });
    const [[fresh]] = await pool.query('SELECT * FROM users WHERE id = ?', [row.id]);
    res.json({ user: publicUser(fresh) });
});

/** POST /api/team/:id/password { password } — resetarea parolei de către birou (șoferul a pierdut accesul). */
router.post('/:id/password', async (req, res) => {
    const row = await loadManaged(req, res);
    if (!row) return;
    const password = String(req.body?.password || '');
    if (password.length < 8) return res.status(400).json({ error: 'The password needs at least 8 characters.' });
    await pool.query('UPDATE users SET password_hash = ?, session_version = session_version + 1 WHERE id = ?', [await bcrypt.hash(password, 12), row.id]);
    await audit(req.user.id, 'password_set_by_office', 'user', row.id);
    res.json({ ok: true });
});

/** POST /api/team/:id/active { active } — dezactivare pe loc (sesiunile se închid imediat) sau reactivare. */
router.post('/:id/active', async (req, res) => {
    const row = await loadManaged(req, res);
    if (!row) return;
    const active = Boolean(req.body?.active);
    await pool.query(`UPDATE users SET active = ?${active ? '' : ', session_version = session_version + 1'} WHERE id = ?`, [active ? 1 : 0, row.id]);
    await audit(req.user.id, active ? 'user_enabled' : 'user_disabled', 'user', row.id);
    const [[fresh]] = await pool.query('SELECT * FROM users WHERE id = ?', [row.id]);
    res.json({ user: publicUser(fresh) });
});

export default router;
