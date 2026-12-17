// Configurația aplicației, din variabilele de mediu.
// Pe Hostinger: hPanel → aplicația Node.js → Environment variables. Local: backend-api/.env.
// Dacă lipsește ceva, serverul pornește în „mod de diagnostic”: /api/health arată ce lipsește
// (doar numele variabilelor, niciodată valorile).

const isProduction = process.env.NODE_ENV !== 'development';

export const configProblems = [];

function read(name, { fallbackForDev } = {}) {
    const value = process.env[name];
    if (value && value.trim() !== '') return value.trim();
    if (!isProduction && fallbackForDev !== undefined) return fallbackForDev;
    configProblems.push(`${name} is missing`);
    return null;
}

const jwtSecret = read('JWT_SECRET', { fallbackForDev: 'dev-only-secret-change-me-dev-only-secret' });
if (jwtSecret && jwtSecret.length < 32) configProblems.push('JWT_SECRET must be at least 32 characters');

export const config = {
    isProduction,
    port: Number(process.env.PORT) || 3000,

    db: {
        host: process.env.DB_HOST || 'localhost',
        port: Number(process.env.DB_PORT) || 3306,
        user: read('DB_USER'),
        password: process.env.DB_PASSWORD ?? '',
        database: read('DB_NAME')
    },

    jwtSecret: jwtSecret && jwtSecret.length >= 32 ? jwtSecret : null,
    sessionDays: Number(process.env.SESSION_DAYS) || 14,

    // Contul de administrator creat la prima pornire, dacă nu există niciunul
    adminEmail: process.env.ADMIN_EMAIL?.trim().toLowerCase() || null,
    adminPassword: process.env.ADMIN_PASSWORD || null,
    adminName: process.env.ADMIN_NAME?.trim() || 'RELOQ Admin',

    // Adresa publică (linkuri din emailuri), ex. https://inventory.reloqmove.com
    appUrl: process.env.APP_URL?.trim().replace(/\/+$/, '') || null,

    // Email (orders@reloqmove.com)
    smtp: {
        host: process.env.SMTP_HOST?.trim() || null,
        port: Number(process.env.SMTP_PORT) || 465,
        user: process.env.SMTP_USER?.trim() || null,
        pass: process.env.SMTP_PASS || null
    },
    mailFrom: process.env.MAIL_FROM?.trim() || null
};

if (isProduction && !process.env.DB_PASSWORD) configProblems.push('DB_PASSWORD is missing');

export const configOk = configProblems.length === 0;
