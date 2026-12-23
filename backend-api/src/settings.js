// Setările biroului, păstrate în tabelul `settings`. Valorile lipsă iau valoarea implicită de mai jos.
import { pool } from './db.js';
import { PICKUP_AGREEMENT, DELIVERY_AGREEMENT } from './inventory.js';

export const SETTING_DEFAULTS = {
    googleReviewUrl: '',
    yelpReviewUrl: '',
    alertEmails: '', // gol = emailul administratorului
    linkDays: '30', // câte zile după livrare rămâne valabil linkul clientului
    customerEmails: '1', // emailuri automate către client la fiecare pas (1 = da)
    retentionYears: '3', // după câți ani se șterg joburile terminate / arhivate (0 = niciodată)
    pickupAgreement: PICKUP_AGREEMENT,
    deliveryAgreement: DELIVERY_AGREEMENT
};

let cache = null;
let cacheAt = 0;

export async function getSettings() {
    if (cache && Date.now() - cacheAt < 30_000) return cache;
    const [rows] = await pool.query('SELECT k, v FROM settings');
    const out = { ...SETTING_DEFAULTS };
    for (const r of rows) if (r.k in out && r.v !== null && r.v !== '') out[r.k] = r.v;
    cache = out;
    cacheAt = Date.now();
    return out;
}

export async function saveSettings(values) {
    const entries = Object.entries(values).filter(([k]) => k in SETTING_DEFAULTS);
    for (const [k, v] of entries) {
        await pool.query('INSERT INTO settings (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [k, String(v ?? '')]);
    }
    cache = null;
    return getSettings();
}

/** Adresele care primesc alertele biroului: din setări, altfel administratorii activi. */
export async function alertRecipients() {
    const s = await getSettings();
    const list = s.alertEmails
        .split(/[,;\s]+/)
        .map((e) => e.trim().toLowerCase())
        .filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
    if (list.length) return list;
    const [rows] = await pool.query("SELECT email FROM users WHERE role = 'admin' AND active = 1 AND email IS NOT NULL");
    return rows.map((r) => r.email);
}
