// Echipa: administratorul gestionează dispecerii și șoferii; dispecerul gestionează șoferii.
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { z } from 'zod';
import { pool } from '../db.js';
import { requireOffice, publicUser, normalizePhone, validPhone, audit } from '../auth.js';
import { sendInvite } from '../invite.js';

const router = Router();
router.use(requireOffice);

/** Ce roluri poate gestiona cel logat. */
// Administratorul și developerul au acces complet; contul de administrator se schimbă doar de el însuși.
const manageable = (user) => (user.role === 'admin' || user.role === 'developer' ? ['developer', 'dispatcher', 'driver'] : ['driver']);

router.get('/', async (req, res) => {
    const [rows] = await pool.query("SELECT * FROM users ORDER BY active DESC, FIELD(role, 'admin', 'developer', 'dispatcher', 'driver'), full_name");
    res.json({ users: rows.map(publicUser), canManage: manageable(req.user) });
});

const memberSchema = z.object({
    role: z.enum(['developer', 'dispatcher', 'driver']),
    fullName: z.string().trim().min(2).max(120),
    email: z.string().trim().toLowerCase().email().max(190).optional().or(z.literal('')),
    phone: z.string().trim().max(30).optional().or(z.literal('')),
    // Fără parolă: persoana primește pe email un link ca să și-o aleagă singură.
    password: z.string().max(200).optional().or(z.literal(''))
});

/** Verifică datele de login: dispecerul are nevoie de email, șoferul de email sau telefon. Întoarce { email, phone } sau { error }. */
async function loginFields(role, emailIn, phoneIn, excludeId = 0) {
    const email = emailIn ? emailIn : null;
    const phone = phoneIn ? normalizePhone(phoneIn) : null;
    if (phone && !validPhone(phone)) return { error: 'Enter a 10-digit US phone number.' };
    if (role !== 'driver' && !email) return { error: 'Office accounts log in with their email: enter one.' };
    if (role === 'driver' && !phone && !email) return { error: 'Enter the driver’s email (or phone number) so they can log in.' };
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
        return res.status(400).json({ error: field === 'email' ? 'Enter a valid email.' : 'Check the name and details.' });
    }
    const d = parsed.data;
    if (!manageable(req.user).includes(d.role)) return res.status(403).json({ error: 'Only the administrator can add office accounts.' });
    if (d.password && d.password.length < 8) return res.status(400).json({ error: 'The password needs at least 8 characters.' });
    if (!d.password && !d.email) return res.status(400).json({ error: 'Enter an email to send the invite, or set a password.' });
    const fields = await loginFields(d.role, d.email, d.phone);
    if (fields.error) return res.status(400).json({ error: fields.error });
    // Fără parolă aleasă de birou: o parolă aleatorie, nefolosibilă, până la invitație.
    const password = d.password || crypto.randomBytes(24).toString('base64url');
    const [result] = await pool.query('INSERT INTO users (role, full_name, email, phone, password_hash) VALUES (?, ?, ?, ?, ?)', [
        d.role,
        d.fullName,
        fields.email,
        fields.phone,
        await bcrypt.hash(password, 12)
    ]);
    await audit(req.user.id, 'user_created', 'user', result.insertId, { role: d.role, name: d.fullName });
    const [[row]] = await pool.query('SELECT * FROM users WHERE id = ?', [result.insertId]);
    let invited = false;
    if (!d.password) {
        invited = await sendInvite(row, req.user.fullName).catch((err) => {
            console.error('Invite email failed:', err.message);
            return false;
        });
        if (invited) await audit(req.user.id, 'user_invited', 'user', row.id, { email: row.email });
    }
    res.status(201).json({ user: publicUser(row), invited });
});

/** POST /api/team/:id/invite — trimite din nou linkul de alegere a parolei. */
router.post('/:id/invite', async (req, res) => {
    const row = await loadManaged(req, res);
    if (!row) return;
    if (!row.email) return res.status(400).json({ error: 'Add an email for this person first.' });
    if (!row.active) return res.status(409).json({ error: 'This account is disabled.' });
    const sent = await sendInvite(row, req.user.fullName).catch(() => false);
    if (!sent) return res.status(503).json({ error: 'The email could not be sent. Check the email settings.' });
    await audit(req.user.id, 'user_invited', 'user', row.id, { email: row.email });
    res.json({ ok: true });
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
