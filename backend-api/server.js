// RELOQ Inventory — servește API-ul (/api/...) și aplicația React compilată (frontend-client/dist)
// de pe același domeniu (inventory.reloqmove.com), deci fără CORS și cu cookie-uri de sesiune sigure.

import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { config, configOk, configProblems } from './src/config.js';
import { pool, migrate } from './src/db.js';
import { loadUser } from './src/auth.js';
import { mailEnabled } from './src/mailer.js';
import { reportError, watchProcessErrors, scheduleMaintenance } from './src/ops.js';

watchProcessErrors();
import authRoutes from './src/routes/auth.js';
import teamRoutes from './src/routes/team.js';
import jobRoutes from './src/routes/jobs.js';
import stageRoutes from './src/routes/stages.js';
import publicRoutes from './src/routes/public.js';
import settingsRoutes from './src/routes/settings.js';
import dashboardRoutes from './src/routes/dashboard.js';
import reportRoutes from './src/routes/reports.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../frontend-client/dist');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1); // Hostinger rulează aplicația în spatele unui proxy

// Aplicație internă: nu se indexează în Google
app.use((_req, res, next) => {
    res.set('X-Robots-Tag', 'noindex, nofollow');
    next();
});

app.use(
    helmet({
        contentSecurityPolicy: {
            useDefaults: true,
            directives: {
                'script-src': ["'self'", "'wasm-unsafe-eval'"], // cititorul QR (ZXing, WebAssembly)
                'style-src': ["'self'", "'unsafe-inline'"],
                'font-src': ["'self'"],
                'img-src': ["'self'", 'data:', 'blob:'],
                'connect-src': ["'self'"]
            }
        },
        crossOriginEmbedderPolicy: false,
        referrerPolicy: { policy: 'strict-origin-when-cross-origin' }
    })
);

app.use('/email-logo.png', (_req, res, next) => {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    next();
});

app.use(express.json({ limit: '2mb' })); // semnăturile vin ca PNG în JSON
app.use(cookieParser());
app.use('/api', loadUser);

app.get('/api/health', async (_req, res) => {
    if (!configOk) return res.status(503).json({ ok: false, problems: configProblems });
    try {
        await pool.query('SELECT 1');
        res.json({ ok: true, db: 'connected', email: mailEnabled });
    } catch (err) {
        console.error(`[inventory] Health: baza de date nu răspunde (${err.code || 'UNKNOWN'})`);
        res.status(503).json({ ok: false, db: 'unreachable', error: err.code || 'UNKNOWN' });
    }
});

app.use('/api', (_req, res, next) => {
    if (configOk) return next();
    res.status(503).json({ error: 'RELOQ Inventory is not configured yet.' });
});

app.use('/api/auth', authRoutes);
app.use('/api/team', teamRoutes);
app.use('/api/public', publicRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api', settingsRoutes);
app.use('/api/jobs', stageRoutes);
app.use('/api/jobs', jobRoutes);
app.use('/api', (_req, res) => res.status(404).json({ error: 'API route not found.' }));

// Aplicația React: fișierele compilate + index.html pentru orice altă rută (React Router)
if (fs.existsSync(distDir)) {
    app.use(
        express.static(distDir, {
            index: false,
            setHeaders: (res, file) => {
                if (file.includes(`${path.sep}assets${path.sep}`)) res.set('Cache-Control', 'public, max-age=31536000, immutable');
            }
        })
    );
    app.get(/^(?!\/api\/).*/, (_req, res) => {
        res.set('Cache-Control', 'no-cache');
        res.sendFile(path.join(distDir, 'index.html'));
    });
} else {
    app.get('/', (_req, res) => res.type('text/plain').send('RELOQ Inventory API is running. Build the frontend with `npm run build`.'));
}

app.use((err, req, res, _next) => {
    // Erorile serverului (500) ajung și pe email la dezvoltator / administrator, cel mult o dată pe oră pentru aceeași eroare
    if (!err.status || err.status >= 500) reportError(err, `${req.method} ${req.originalUrl.split('?')[0]}`);
    else console.error('[inventory] Eroare neașteptată:', err);
    if (res.headersSent) return;
    res.status(err.status || 500).json({ error: 'Something went wrong. Please try again.' });
});

async function start() {
    if (configOk) {
        try {
            await migrate();
            console.log('[inventory] Baza de date este pregătită.');
            scheduleMaintenance();
        } catch (err) {
            console.error(`[inventory] Migrarea bazei de date a eșuat (${err.code || err.message}).`);
        }
    } else {
        console.warn(`[inventory] Configurație incompletă: ${configProblems.join(', ')}`);
    }
    app.listen(config.port, () => console.log(`[inventory] Server pornit pe portul ${config.port}`));
}

start();
