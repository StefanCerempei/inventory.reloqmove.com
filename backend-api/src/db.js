import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import { config } from './config.js';

export const pool = mysql.createPool({
    ...config.db,
    waitForConnections: true,
    connectionLimit: 10,
    charset: 'utf8mb4',
    timezone: 'Z',
    decimalNumbers: true
});

const schemaPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'schema.sql');

/** Creează tabelele care lipsesc și primul cont de administrator (din ADMIN_EMAIL / ADMIN_PASSWORD). */
export async function migrate() {
    const sql = await fs.readFile(schemaPath, 'utf8');
    const statements = sql
        .split(/;\s*(?:\r?\n|$)/)
        .map((s) => s.replace(/^\s*--.*$/gm, '').trim())
        .filter(Boolean);
    for (const statement of statements) await pool.query(statement);
    await seedAdmin();
    await seedCatalog();
}

/** Catalogul inițial, doar dacă e gol (modificările biroului nu se suprascriu). */
async function seedCatalog() {
    const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM catalog_items');
    if (n > 0) return;
    const { CATALOG_SEED } = await import('./inventory.js');
    await pool.query('INSERT INTO catalog_items (name, room, cf, size) VALUES ?', [CATALOG_SEED]);
}

async function seedAdmin() {
    const [[{ n }]] = await pool.query("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'");
    if (n > 0) return;
    if (!config.adminEmail || !config.adminPassword || config.adminPassword.length < 10) {
        console.warn('[inventory] Niciun administrator: setează ADMIN_EMAIL și ADMIN_PASSWORD (minim 10 caractere).');
        return;
    }
    const hash = await bcrypt.hash(config.adminPassword, 12);
    await pool.query("INSERT INTO users (role, full_name, email, password_hash) VALUES ('admin', ?, ?, ?)", [
        config.adminName,
        config.adminEmail,
        hash
    ]);
    console.log(`[inventory] Cont de administrator creat: ${config.adminEmail}`);
}
