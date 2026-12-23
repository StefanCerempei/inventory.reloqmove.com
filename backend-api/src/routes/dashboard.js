// Dashboard-ul biroului: cifre, mutările din zilele următoare, ce e în lucru acum, ce cere atenție, activitatea recentă.
import { Router } from 'express';
import { pool } from '../db.js';
import { requireOffice, formatPhone, audit } from '../auth.js';
import { STAGES } from '../inventory.js';
import { sqlToday } from '../localDate.js';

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
    attention_resolved: 'Marked as resolved',
    link_sent_email: 'Customer link emailed',
    link_sent_sms: 'Customer link texted'
};

router.get('/', async (_req, res) => {
    const [[[counts]], [upcoming], [live], [crew], [damages], [strangers], [activity]] = await Promise.all([
        pool.query(
            `SELECT
                SUM(status = 'open') AS active,
                SUM(status <> 'archived' AND move_date >= DATE_FORMAT(${sqlToday()}, '%Y-%m-01')
                    AND move_date < DATE_FORMAT(${sqlToday()}, '%Y-%m-01') + INTERVAL 1 MONTH) AS this_month,
                SUM(status = 'open' AND move_date = ${sqlToday()}) AS today,
                SUM(status = 'completed' AND completed_at >= ${sqlToday()} - INTERVAL 6 DAY) AS done_week
               FROM jobs`
        ),
        // Mutările de azi și din următoarele 7 zile (încă deschise)
        pool.query(
            `SELECT j.id, j.request_no, j.customer_name, DATE_FORMAT(j.move_date, '%Y-%m-%d') AS move_day, j.pickup_address,
                    j.delivery_address, j.storage_in_transit, ${LEAD} AS lead_name, ${ITEMS} AS items,
                    (SELECT s.kind FROM job_stages s WHERE s.id = ${CURRENT}) AS stage_kind,
                    (SELECT s.status FROM job_stages s WHERE s.id = ${CURRENT}) AS stage_status
               FROM jobs j
              WHERE j.status = 'open' AND j.move_date BETWEEN ${sqlToday()} AND ${sqlToday()} + INTERVAL 7 DAY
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
        // Echipa: toți șoferii, cu ce fac azi
        pool.query(
            `SELECT u.id, u.full_name, u.email, u.phone, u.active, u.last_login_at,
                    (SELECT COUNT(*) FROM job_drivers jd JOIN jobs j ON j.id = jd.job_id WHERE jd.user_id = u.id AND j.status = 'open') AS open_jobs,
                    (SELECT JSON_OBJECT('id', j.id, 'requestNo', j.request_no, 'customerName', j.customer_name)
                       FROM job_drivers jd JOIN jobs j ON j.id = jd.job_id
                      WHERE jd.user_id = u.id AND j.status = 'open' AND j.move_date = ${sqlToday()} ORDER BY j.id LIMIT 1) AS today_job,
                    (SELECT JSON_OBJECT('id', j.id, 'requestNo', j.request_no, 'customerName', j.customer_name, 'kind', s.kind)
                       FROM job_drivers jd JOIN jobs j ON j.id = jd.job_id JOIN job_stages s ON s.job_id = j.id AND s.status = 'in_progress'
                      WHERE jd.user_id = u.id AND j.status = 'open' ORDER BY s.started_at DESC LIMIT 1) AS live_job
               FROM users u
              WHERE u.role = 'driver'
              ORDER BY u.active DESC, u.full_name`
        ),
        // Daune / lipsuri din ultimele 14 zile, pe job
        pool.query(
            `SELECT j.id, j.request_no, j.customer_name, SUM(d.kind = 'damage') AS damages, SUM(d.kind = 'missing') AS missing,
                    MAX(d.created_at) AS last_at
               FROM damage_reports d JOIN jobs j ON j.id = d.job_id
               LEFT JOIN attention_resolved r ON r.job_id = j.id AND r.type = 'damage'
              WHERE d.created_at >= NOW() - INTERVAL 14 DAY AND (r.resolved_at IS NULL OR d.created_at > r.resolved_at)
              GROUP BY j.id ORDER BY last_at DESC LIMIT 8`
        ),
        pool.query(
            `SELECT j.id, j.request_no, j.customer_name, COUNT(*) AS n, MAX(a.created_at) AS last_at
               FROM audit_log a JOIN job_stages s ON s.id = a.entity_id JOIN jobs j ON j.id = s.job_id
               LEFT JOIN attention_resolved r ON r.job_id = j.id AND r.type = 'sticker'
              WHERE a.action = 'sticker_not_on_inventory' AND a.entity = 'stage' AND a.created_at >= NOW() - INTERVAL 14 DAY
                AND (r.resolved_at IS NULL OR a.created_at > r.resolved_at)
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

    const parse = (v) => {
        if (!v) return null;
        if (typeof v === 'object') return v;
        try {
            return JSON.parse(v);
        } catch {
            return null;
        }
    };

    res.json({
        crew: crew.map((u) => {
            const liveJob = parse(u.live_job);
            return {
                id: u.id,
                fullName: u.full_name,
                email: u.email || '',
                phone: formatPhone(u.phone) || '',
                active: Boolean(u.active),
                joined: Boolean(u.last_login_at),
                openJobs: Number(u.open_jobs) || 0,
                todayJob: parse(u.today_job),
                liveJob: liveJob ? { ...liveJob, stage: STAGES[liveJob.kind] } : null
            };
        }),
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

/** „Resolved” pe un rând din Needs attention: dispare până apare ceva nou pe același job. */
router.post('/attention/resolve', async (req, res) => {
    const jobId = Number(req.body?.jobId) || 0;
    const type = req.body?.type;
    if (!jobId || !['damage', 'sticker'].includes(type)) return res.status(400).json({ error: 'Invalid request.' });
    const [[j]] = await pool.query('SELECT id FROM jobs WHERE id = ?', [jobId]);
    if (!j) return res.status(404).json({ error: 'Job not found.' });
    await pool.query(
        `INSERT INTO attention_resolved (job_id, type, resolved_at, resolved_by) VALUES (?, ?, NOW(), ?)
         ON DUPLICATE KEY UPDATE resolved_at = NOW(), resolved_by = VALUES(resolved_by)`,
        [jobId, type, req.user.id]
    );
    await audit(req.user.id, 'attention_resolved', 'job', jobId, { type });
    res.json({ ok: true });
});

export default router;
