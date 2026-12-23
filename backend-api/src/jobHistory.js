// Istoricul unui job (din audit_log) și emailul către șoferii atribuiți pe job.
import { pool } from './db.js';
import { config } from './config.js';
import { sendMail, layout, esc, mailEnabled } from './mailer.js';
import { STAGES } from './inventory.js';
import { CUSTOMER_STEPS } from './customerMail.js';

/** Câmpurile urmărite la editarea jobului: coloana din baza de date → eticheta din istoric. */
export const TRACKED_FIELDS = {
    request_no: 'Request #',
    lot_no: 'LOT #',
    customer_name: 'Customer name',
    customer_phone: 'Phone',
    customer_phone2: 'Second phone',
    customer_email: 'Customer email',
    pickup_address: 'Pickup address',
    delivery_address: 'Delivery address',
    move_day: 'Move date',
    service_type: 'Service type',
    move_type: 'Move type',
    storage_in_transit: 'Storage in Transit',
    sticker_color: 'Sticker color',
    sticker_start: 'Sticker start',
    sticker_type: 'Sticker type',
    office_notes: 'Office notes',
    warehouse_name: 'Warehouse',
    warehouse_address: 'Warehouse address',
    warehouse_unit: 'Warehouse unit'
};

const norm = (v) => (v == null ? '' : String(v).trim());
/** Etichetele câmpurilor schimbate între două rânduri ale jobului. */
export const changedFields = (before, after) =>
    Object.entries(TRACKED_FIELDS)
        .filter(([k]) => norm(before[k]) !== norm(after[k]))
        .map(([, label]) => label);

const stageName = (kind) => STAGES[kind] || kind || '';
const sticker = (n) => (n ? `#${n}` : '');

/** Textul unui rând de istoric. */
function describe(action, d) {
    switch (action) {
        case 'job_created':
            return 'Created the job';
        case 'job_updated':
            return d?.fields?.length ? `Edited: ${d.fields.join(', ')}` : 'Edited the job';
        case 'team_changed':
            return [d?.added?.length ? `Assigned ${d.added.join(', ')}` : '', d?.removed?.length ? `Removed ${d.removed.join(', ')}` : '']
                .filter(Boolean)
                .join(' · ') || 'Changed the crew';
        case 'driver_notified':
            return `Emailed the job to ${d?.names?.join(', ') || 'the crew'}`;
        case 'warehouse_updated':
            return 'Updated the warehouse details';
        case 'job_archived':
            return 'Archived the job';
        case 'job_reopened':
            return 'Restored the job';
        case 'item_added':
            return `Added item ${sticker(d?.sticker)} ${d?.name || ''}`.trim();
        case 'item_updated':
            return `Edited item ${sticker(d?.sticker)}`;
        case 'item_voided':
            return `Voided item ${sticker(d?.sticker)}`;
        case 'item_restored':
            return `Restored item ${sticker(d?.sticker)}`;
        case 'materials_updated':
            return 'Updated packing materials';
        case 'photo_added':
            return `Added a photo to item ${sticker(d?.sticker)}`;
        case 'photo_deleted':
            return 'Deleted a photo';
        case 'pickup_signed':
            return `Pickup inventory signed${d?.customer ? ` by ${d.customer}` : ''}`;
        case 'link_sent_sms':
            return 'Sent the customer link by text';
        case 'customer_emailed':
            return `Emailed the customer: ${CUSTOMER_STEPS[d?.step] || 'update'}${d?.email ? ` (${d.email})` : ''}`;
        case 'link_sent_email':
            return `Emailed the customer link${d?.email ? ` to ${d.email}` : ''}`;
        case 'stage_uncheck':
            return `${stageName(d?.stage)}: unchecked ${sticker(d?.sticker)}`;
        case 'stage_check_all':
            return `${stageName(d?.stage)}: Check All (${d?.added ?? 0} items)`;
        case 'damage_reported':
            return `${stageName(d?.stage)}: damage reported${d?.sticker ? ` on ${sticker(d.sticker)}` : ''}`;
        case 'damage_deleted':
            return `${stageName(d?.stage)}: damage report deleted${d?.sticker ? ` (${sticker(d.sticker)})` : ''}`;
        case 'customer_turn':
            return `Customer's Turn: ${d?.allDelivered ? 'all delivered' : 'items missing'}${d?.anyDamage ? ', damage reported' : ''}`;
        case 'stage_completed':
            return `${stageName(d?.stage)} completed`;
        case 'job_completed':
            return `Delivery completed${d?.missing?.length ? ` (missing ${d.missing.map(sticker).join(', ')})` : ''}`;
        case 'attention_resolved':
            return 'Marked an alert as resolved';
        case 'sticker_not_on_inventory':
            return `Scanned ${sticker(d?.stickerNo)}, not on this inventory`;
        default:
            return action.replace(/_/g, ' ');
    }
}

/** Istoricul jobului, cel mai nou primul. */
export async function jobHistory(jobId, limit = 300) {
    // Etapele jobului: unele acțiuni (ex. sticker scanat greșit) sunt notate pe etapă
    const [stages] = await pool.query('SELECT id FROM job_stages WHERE job_id = ?', [jobId]);
    const stageIds = stages.map((r) => String(r.id));
    const [rows] = await pool.query(
        `SELECT a.id, a.action, a.details, a.created_at, u.full_name, u.role
           FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
          WHERE (a.entity = 'job' AND a.entity_id = ?)${stageIds.length ? " OR (a.entity = 'stage' AND a.entity_id IN (?))" : ''}
          ORDER BY a.created_at DESC, a.id DESC
          LIMIT ?`,
        stageIds.length ? [String(jobId), stageIds, limit] : [String(jobId), limit]
    );
    return rows.map((r) => {
        let d = null;
        try {
            d = r.details ? JSON.parse(r.details) : null;
        } catch {
            d = null;
        }
        return {
            id: r.id,
            at: new Date(r.created_at).toISOString(),
            by: r.full_name || (r.action === 'customer_turn' ? 'Customer' : 'System'),
            action: r.action,
            text: describe(r.action, d)
        };
    });
}

/**
 * Email către șoferii nou atribuiți pe job (doar cei cu email). Întoarce numele celor anunțați.
 * Nu blochează salvarea: o eroare de email doar se scrie în log.
 */
export async function notifyAssignedDrivers(job, driverIds, assignedBy) {
    if (!driverIds.length || !mailEnabled) return [];
    const [users] = await pool.query("SELECT id, full_name, email FROM users WHERE id IN (?) AND role = 'driver' AND active = 1 AND email IS NOT NULL AND email <> ''", [
        driverIds
    ]);
    const url = config.appUrl ? `${config.appUrl}/jobs/${job.id}` : null;
    const when = job.move_day
        ? new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${job.move_day}T00:00:00Z`))
        : 'date not set yet';
    const route = [job.pickup_address, job.delivery_address].filter(Boolean).map(esc).join(' → ');
    const sent = [];
    for (const u of users) {
        const ok = await sendMail({
            to: u.email,
            subject: `New job: #${job.request_no} · ${job.customer_name}`,
            html: layout({
                title: `You're on job #${esc(job.request_no)}`,
                intro: `Hi ${esc(u.full_name.split(' ')[0])}, ${esc(assignedBy || 'the office')} added you to the crew for <strong>${esc(job.customer_name)}</strong> on <strong>${esc(when)}</strong>.${
                    route ? `<br><br>${route}` : ''
                }`,
                buttonUrl: url,
                buttonText: 'Open the job',
                footer: 'The inventory, stickers and checklists are in RELOQ Inventory.'
            }),
            text: `You're on job #${job.request_no} (${job.customer_name}), ${when}.${url ? ` Open it: ${url}` : ''}`
        });
        if (ok) sent.push(u.full_name);
    }
    return sent;
}
