// PDF-urile unui job, generate la cerere: în aplicație, pe pagina clientului și ca atașament în emailuri.
import { pool } from './db.js';
import { fullJob } from './routes/jobs.js';
import { stageCtx, stageState } from './routes/stages.js';
import { buildInventoryPdf, buildBingoPdf } from './pdf.js';
import { getSettings } from './settings.js';
import { ensureToken, customerUrl } from './alerts.js';

const safe = (v) => String(v).replace(/[^A-Za-z0-9_-]+/g, '-');

/** PDF-ul de inventar. `row` = rândul din `jobs`. */
export async function inventoryPdfFor(row) {
    const job = await fullJob(row);
    const [sigRows] = await pool.query('SELECT kind, image FROM job_signatures WHERE job_id = ?', [row.id]);
    const images = Object.fromEntries(sigRows.map((r) => [r.kind, r.image]));
    const settings = await getSettings();
    const buffer = await buildInventoryPdf(job, images, { url: customerUrl(await ensureToken(row.id)), agreement: settings.pickupAgreement });
    return { buffer, filename: `RELOQ-Inventory-${safe(job.requestNo)}.pdf` };
}

/** PDF-ul Bingo al unei etape (la Final Delivery: raportul de livrare). */
export async function stagePdfFor(row, kind) {
    const ctx = await stageCtx(row, kind);
    if (!ctx) return null;
    const state = await stageState(ctx);
    const [[so]] = await pool.query('SELECT handed_image, received_image FROM stage_signoffs WHERE stage_id = ?', [ctx.stage.id]);
    const [photoCounts] = await pool.query(
        'SELECT p.damage_id, COUNT(*) AS n FROM damage_photos p JOIN damage_reports d ON d.id = p.damage_id WHERE d.stage_id = ? GROUP BY p.damage_id',
        [ctx.stage.id]
    );
    const url = kind === 'delivery' ? customerUrl(await ensureToken(row.id)) : null;
    const buffer = await buildBingoPdf(state, { handed: so?.handed_image, received: so?.received_image }, photoCounts, { url });
    const name = kind === 'delivery' ? 'Delivery-Report' : `Bingo-${kind}`;
    return { buffer, filename: `RELOQ-${name}-${safe(state.job.requestNo)}.pdf` };
}
