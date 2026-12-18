// Dashboard-ul biroului: cifre, mutările din zilele următoare, ce e în lucru acum, ce cere atenție, activitatea recentă.
import { Router } from 'express';
import { pool } from '../db.js';
import { requireOffice } from '../auth.js';
import { STAGES, STORAGE_LIMIT_DAYS } from '../inventory.js';
import { getSettings } from '../settings.js';

const router = Router();
router.use(requireOffice);

const LEAD = `(SELECT u.full_name FROM job_drivers jd JOIN users u ON u.id = jd.user_id WHERE jd.job_id = j.id AND jd.is_lead = 1 LIMIT 1)`;
const ITEMS = `(SELECT COUNT(*) FROM job_items i WHERE i.job_id = j.id AND i.voided = 0)`;
/** Prima etapă nefinalizată (unde se află jobul). */
const CURRENT = `(SELECT s.id FROM job_stages s WHERE s.job_id = j.id AND s.status <> 'done' ORDER BY s.position LIMIT 1)`;

const ACTIVITY = {
    job_created: 'New job',
    pickup_signed: 'Pickup inventory signed',
    stage_completed: 'Stage closed',
    customer_turn: 'Customer checked the delivery',
    job_completed: 'Job completed',
    damage_reported: 'Damage reported',
    link_sent_email: 'Customer link emailed',
    link_sent_sms: 'Customer link texted'
};

router.get('/', async (_req, res) => {
    const settings = await getSettings();
    const alertDays = Number(settings.storageAlertDays) || 30;

    const [[[counts]], [upcoming], [live], [storage], [damages], [feedback], [strangers], [activity]] = await Promise.all([
        pool.query(
            `SELECT
                SUM(status = 'open') AS active,
                SUM(status <> 'archived' AND move_date >= DATE_FORMAT(CURDATE(), '%Y-%m-01')
                    AND move_date < DATE_FORMAT(CURDATE(), '%Y-%m-01') + INTERVAL 1 MONTH) AS this_month,
                SUM(status = 'open' AND move_date = CURDATE()) AS today,
                SUM(status = 'completed' AND completed_at >= CURDATE() - INTERVAL 6 DAY) AS done_week
               FROM jobs`
        ),
        // Mutările de azi și din următoarele 7 zile (încă deschise)
        pool.query(
            `SELECT j.id, j.request_no, j.customer_name, DATE_FORMAT(j.move_date, '%Y-%m-%d') AS move_day, j.pickup_address,
                    j.delivery_address, j.storage_in_transit, ${LEAD} AS lead_name, ${ITEMS} AS items,
                    (SELECT s.kind FROM job_stages s WHERE s.id = ${CURRENT}) AS stage_kind,
                    (SELECT s.status FROM job_stages s WHERE s.id = ${CURRENT}) AS stage_status
               FROM jobs j
              WHERE j.status = 'open' AND j.move_date BETWEEN CURDATE() AND CURDATE() + INTERVAL 7 DAY
              ORDER BY j.move_date, j.id
              LIMIT 12`
        ),
        // În lucru acum: o etapă începută, dar neînchisă
        pool.query(
            `SELECT j.id, j.request_no, j.customer_name, s.kind, s.started_at, ${LEAD} AS lead_name, ${ITEMS} AS items,
                    (SELECT COUNT(*) FROM stage_checks c JOIN job_items i ON i.id = c.item_id AND i.voided = 0 WHERE c.stage_id = s.id) AS checked
               FROM job_stages s JOIN jobs j ON j.id = s.job_id
              WHERE j.status = 'open' AND s.status = 'in_progress'
              ORDER BY s.started_at DESC
              LIMIT 10`
        ),
        pool.query(
            `SELECT j.id, j.request_no, j.customer_name, DATEDIFF(NOW(), a.completed_at) AS days
               FROM jobs j
               JOIN job_stages a ON a.job_id = j.id AND a.kind = 'warehouse_in' AND a.status = 'done'
               JOIN job_stages b ON b.job_id = j.id AND b.kind = 'warehouse_out' AND b.status <> 'done'
              WHERE j.status = 'open' AND DATEDIFF(NOW(), a.completed_at) >= ?`,
            [STORAGE_LIMIT_DAYS - alertDays]
        ),
        // Daune / lipsuri din ultimele 14 zile, pe job
        pool.query(
            `SELECT j.id, j.request_no, j.customer_name, SUM(d.kind = 'damage') AS damages, SUM(d.kind = 'missing') AS missing,
                    MAX(d.created_at) AS last_at
               FROM damage_reports d JOIN jobs j ON j.id = d.job_id
              WHERE d.created_at >= NOW() - INTERVAL 14 DAY
              GROUP BY j.id ORDER BY last_at DESC LIMIT 8`
        ),
        pool.query(
            `SELECT j.id, j.request_no, j.customer_name, f.message, f.created_at
               FROM job_feedback f JOIN jobs j ON j.id = f.job_id
              WHERE f.rating = 'bad' AND f.created_at >= NOW() - INTERVAL 30 DAY
              ORDER BY f.created_at DESC LIMIT 5`
        ),
        pool.query(
            `SELECT j.id, j.request_no, j.customer_name, COUNT(*) AS n, MAX(a.created_at) AS last_at
               FROM audit_log a JOIN job_stages s ON s.id = a.entity_id JOIN jobs j ON j.id = s.job_id
              WHERE a.action = 'sticker_not_on_inventory' AND a.entity = 'stage' AND a.created_at >= NOW() - INTERVAL 14 DAY
              GROUP BY j.id ORDER BY last_at DESC LIMIT 5`
        ),
        pool.query(
            `SELECT a.action, a.created_at, a.details, u.full_name, j.id AS job_id, j.request_no, j.customer_name
               FROM audit_log a
               JOIN jobs j ON a.entity = 'job' AND j.id = a.entity_id
               LEFT JOIN users u ON u.id = a.user_id
              WHERE a.action IN (${Object.keys(ACTIVITY).map(() => '?').join(', ')})
              ORDER BY a.id DESC LIMIT 12`,
            Object.keys(ACTIVITY)
        )
    ]);

    const job = (r) => ({ id: r.id, requestNo: r.request_no, customerName: r.customer_name });
    const attention = [
        ...storage.map((r) => {
            const left = STORAGE_LIMIT_DAYS - Number(r.days);
            return {
                type: 'storage',
                level: left < 0 ? 'high' : 'mid',
                job: job(r),
                text: left < 0 ? `In storage ${r.days} days — ${-left} days over the 6-month limit` : `In storage ${r.days} days — ${left} days left`,
                to: '/office/storage'
            };
        }),
        ...feedback.map((r) => ({
            type: 'feedback',
            level: 'high',
            job: job(r),
            text: `Not good: “${String(r.message || '').slice(0, 140)}${String(r.message || '').length > 140 ? '…' : ''}”`,
            at: new Date(r.created_at).toISOString()
        })),
        ...damages.map((r) => {
            const parts = [];
            if (Number(r.missing)) parts.push(`${r.missing} missing`);
            if (Number(r.damages)) parts.push(`${r.damages} damaged`);
            return { type: 'damage', level: Number(r.missing) ? 'high' : 'mid', job: job(r), text: parts.join(' · '), at: new Date(r.last_at).toISOString() };
        }),
        ...strangers.map((r) => ({
            type: 'sticker',
            level: 'mid',
            job: job(r),
            text: `${r.n} scan${Number(r.n) > 1 ? 's' : ''} of a sticker not on the pickup inventory`,
            at: new Date(r.last_at).toISOString()
        }))
    ];

    res.json({
        counts: {
            today: Number(counts.today) || 0,
            thisMonth: Number(counts.this_month) || 0,
            active: Number(counts.active) || 0,
            doneWeek: Number(counts.done_week) || 0
        },
        upcoming: upcoming.map((r) => ({
            ...job(r),
            moveDate: r.move_day,
            from: r.pickup_address || '',
            to: r.delivery_address || '',
            storage: Boolean(r.storage_in_transit),
            lead: r.lead_name || '',
            items: Number(r.items),
            stage: r.stage_kind ? STAGES[r.stage_kind] : null,
            stageStatus: r.stage_status || null
        })),
        live: live.map((r) => ({
            ...job(r),
            stage: STAGES[r.kind],
            kind: r.kind,
            lead: r.lead_name || '',
            items: Number(r.items),
            checked: Number(r.checked),
            startedAt: r.started_at ? new Date(r.started_at).toISOString() : null
        })),
        attention,
        activity: activity.map((a) => {
            let d = {};
            try {
                d = JSON.parse(a.details || '{}');
            } catch {
                d = {};
            }
            let label = ACTIVITY[a.action];
            if (a.action === 'stage_completed' && d.stage) label = `${STAGES[d.stage] || 'Stage'} closed`;
            if (a.action === 'damage_reported' && d.stage) label = `Damage reported at ${STAGES[d.stage] || 'a stage'}`;
            return {
                action: a.action,
                label,
                by: a.full_name || '',
                at: new Date(a.created_at).toISOString(),
                job: { id: a.job_id, requestNo: a.request_no, customerName: a.customer_name }
            };
        })
    });
});

export default router;
