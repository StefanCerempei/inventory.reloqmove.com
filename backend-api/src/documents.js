// PDF-urile unui job, generate la cerere: în aplicație, pe pagina clientului și ca atașament în emailuri.
import { pool } from './db.js';
import { fullJob } from './routes/jobs.js';
import { stageCtx, stageState } from './routes/stages.js';
import { buildInventoryPdf, buildBingoPdf } from './pdf.js';
import { getSettings } from './settings.js';
import { ensureToken, customerUrl } from './alerts.js';

const safe = (v) => String(v).replace(/[^A-Za-z0-9_-]+/g, '-');

/**
 * PDF-ul de inventar. `row` = rândul din `jobs`.
 * `withPhotos: false` = pentru email: fără poze (un job mare ar face zeci de MB, peste limita serverului de email);
 * PDF-ul spune câte poze sunt și unde se văd online.
 */
export async function inventoryPdfFor(row, { withPhotos = true } = {}) {
    const job = await fullJob(row);
    const [sigRows] = await pool.query('SELECT kind, image FROM job_signatures WHERE job_id = ?', [row.id]);
    const images = Object.fromEntries(sigRows.map((r) => [r.kind, r.image]));
    const settings = await getSettings();
    const [photoRows] = await pool.query('SELECT item_id, data FROM item_photos WHERE job_id = ? ORDER BY id', [row.id]);
    const photos = [];
    for (const it of job.items) {
        if (it.voided) continue;
        for (const p of photoRows.filter((r) => r.item_id === it.id)) photos.push({ data: p.data, caption: `#${it.stickerNo} ${it.name}` });
    }
    const buffer = await buildInventoryPdf(job, images, {
        url: customerUrl(await ensureToken(row.id)),
        agreement: settings.pickupAgreement,
        photos: withPhotos ? photos : [],
        photoCount: photos.length
    });
    return { buffer, filename: `RELOQ-Inventory-${safe(job.requestNo)}.pdf` };
}

/** PDF-ul Bingo al unei etape (la Final Delivery: raportul de livrare). */
export async function stagePdfFor(row, kind) {
    const ctx = await stageCtx(row, kind);
    if (!ctx) return null;
    const state = await stageState(ctx);
    const [[so]] = await pool.query('SELECT handed_image, received_image FROM stage_signoffs WHERE stage_id = ?', [ctx.stage.id]);
    const [damagePhotos] = await pool.query(
        'SELECT p.damage_id, p.data FROM damage_photos p JOIN damage_reports d ON d.id = p.damage_id WHERE d.stage_id = ? ORDER BY p.id',
        [ctx.stage.id]
    );
    const url = kind === 'delivery' ? customerUrl(await ensureToken(row.id)) : null;
    const buffer = await buildBingoPdf(state, { handed: so?.handed_image, received: so?.received_image }, damagePhotos, { url });
    const name = kind === 'delivery' ? 'Delivery-Report' : `Bingo-${kind}`;
    return { buffer, filename: `RELOQ-${name}-${safe(state.job.requestNo)}.pdf` };
}
