// Verificare automată (de 2 ori pe zi): joburile care se apropie de termenul de depozitare de 6 luni.
// Biroul primește un singur email pentru fiecare job.
import { pool } from './db.js';
import { getSettings } from './settings.js';
import { alertOffice, esc } from './alerts.js';
import { STORAGE_LIMIT_DAYS } from './inventory.js';

export async function checkStorageAlerts() {
    const alertDays = Number((await getSettings()).storageAlertDays) || 30;
    const [rows] = await pool.query(
        `SELECT j.id, j.request_no, j.customer_name, DATEDIFF(NOW(), a.completed_at) AS days
           FROM jobs j
           JOIN job_stages a ON a.job_id = j.id AND a.kind = 'warehouse_in' AND a.status = 'done'
           JOIN job_stages b ON b.job_id = j.id AND b.kind = 'warehouse_out' AND b.status <> 'done'
          WHERE j.status = 'open' AND j.storage_alert_sent_at IS NULL AND DATEDIFF(NOW(), a.completed_at) >= ?`,
        [STORAGE_LIMIT_DAYS - alertDays]
    );
    for (const r of rows) {
        const left = STORAGE_LIMIT_DAYS - Number(r.days);
        const sent = await alertOffice({
            subject: `Storage: #${r.request_no} ${r.customer_name} — ${left < 0 ? 'past the 6-month limit' : `${left} days left`}`,
            title: 'Storage limit coming up',
            intro: `The items of ${esc(r.customer_name)} (Request #${esc(r.request_no)}) have been in storage for <strong>${r.days} days</strong>. ${
                left < 0 ? 'They are past the 6-month limit.' : `The 6-month limit is reached in ${left} days.`
            }`,
            jobId: r.id
        });
        if (sent) await pool.query('UPDATE jobs SET storage_alert_sent_at = NOW() WHERE id = ?', [r.id]);
    }
    return rows.length;
}

export function startStorageAlerts() {
    const run = () => checkStorageAlerts().catch((err) => console.error('[inventory] Verificarea depozitului a eșuat:', err.message));
    setTimeout(run, 60_000);
    setInterval(run, 12 * 60 * 60 * 1000).unref();
}
