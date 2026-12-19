// Rapoarte pentru birou: joburi pe lună, daune pe șofer, timpi; export CSV (se deschide în Excel).
import { Router } from 'express';
import { pool } from '../db.js';
import { requireOffice } from '../auth.js';
import { formatPhone } from '../auth.js';
import { SERVICE_TYPES, MOVE_TYPES, VEHICLE_TYPES, LBS_PER_CF } from '../inventory.js';

const router = Router();
router.use(requireOffice);

const labelOf = (list, key) => list.find((x) => x.key === key)?.label || key;
// Data jobului: data mutării, altfel data creării
const JOB_DAY = 'COALESCE(j.move_date, DATE(j.created_at))';

router.get('/summary', async (req, res) => {
    const year = Number(req.query.year) || new Date().getFullYear();
    const [months] = await pool.query(
        `SELECT MONTH(${JOB_DAY}) AS m, COUNT(*) AS jobs, SUM(j.status = 'completed') AS completed,
                SUM((SELECT COUNT(*) FROM job_items i WHERE i.job_id = j.id AND i.voided = 0)) AS items,
                SUM((SELECT COALESCE(SUM(cf), 0) FROM job_items i WHERE i.job_id = j.id AND i.voided = 0)) AS cf,
                SUM((SELECT COUNT(*) FROM damage_reports d WHERE d.job_id = j.id AND d.kind = 'damage')) AS damages,
                SUM((SELECT COUNT(*) FROM damage_reports d WHERE d.job_id = j.id AND d.kind = 'missing')) AS missing
           FROM jobs j WHERE YEAR(${JOB_DAY}) = ? GROUP BY m ORDER BY m`,
        [year]
    );
    const [drivers] = await pool.query(
        `SELECT u.id, u.full_name, COUNT(DISTINCT j.id) AS jobs,
                SUM((SELECT COUNT(*) FROM damage_reports d WHERE d.job_id = j.id AND d.kind = 'damage')) AS damages,
                SUM((SELECT COUNT(*) FROM damage_reports d WHERE d.job_id = j.id AND d.kind = 'missing')) AS missing
           FROM job_drivers jd JOIN users u ON u.id = jd.user_id JOIN jobs j ON j.id = jd.job_id
          WHERE jd.is_lead = 1 AND YEAR(${JOB_DAY}) = ?
          GROUP BY u.id ORDER BY jobs DESC, u.full_name`,
        [year]
    );
    const [[times]] = await pool.query(
        `SELECT AVG(TIMESTAMPDIFF(MINUTE, p.started_at, p.completed_at)) AS pickup_min,
                AVG(TIMESTAMPDIFF(HOUR, p.completed_at, j.completed_at)) AS transit_hours,
                COUNT(*) AS n
           FROM jobs j JOIN job_stages p ON p.job_id = j.id AND p.kind = 'pickup' AND p.status = 'done'
          WHERE j.status = 'completed' AND YEAR(${JOB_DAY}) = ?`,
        [year]
    );
    const [[fb]] = await pool.query(
        `SELECT SUM(f.rating = 'good') AS good, SUM(f.rating = 'bad') AS bad
           FROM job_feedback f JOIN jobs j ON j.id = f.job_id WHERE YEAR(${JOB_DAY}) = ?`,
        [year]
    );
    const byMonth = Array.from({ length: 12 }, (_, i) => {
        const r = months.find((x) => Number(x.m) === i + 1) || {};
        const cf = Math.round(Number(r.cf || 0) * 10) / 10;
        return {
            month: i + 1,
            jobs: Number(r.jobs || 0),
            completed: Number(r.completed || 0),
            items: Number(r.items || 0),
            cf,
            weight: Math.round(cf * LBS_PER_CF),
            damages: Number(r.damages || 0),
            missing: Number(r.missing || 0)
        };
    });
    res.json({
        year,
        byMonth,
        drivers: drivers.map((d) => ({ id: d.id, name: d.full_name, jobs: Number(d.jobs), damages: Number(d.damages || 0), missing: Number(d.missing || 0) })),
        times: {
            completedJobs: Number(times.n || 0),
            avgPickupMinutes: times.pickup_min === null ? null : Math.round(Number(times.pickup_min)),
            avgTransitHours: times.transit_hours === null ? null : Math.round(Number(times.transit_hours))
        },
        feedback: { good: Number(fb.good || 0), bad: Number(fb.bad || 0) }
    });
});

const csvCell = (v) => {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // nu lăsăm Excel să execute formule din date
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const ymd = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');

router.get('/jobs.csv', async (req, res) => {
    const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : '2000-01-01';
    const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? req.query.to : '2999-12-31';
    const [rows] = await pool.query(
        `SELECT j.*, DATE_FORMAT(j.move_date, '%Y-%m-%d') AS move_day,
                (SELECT COUNT(*) FROM job_items i WHERE i.job_id = j.id AND i.voided = 0) AS items,
                (SELECT COALESCE(SUM(cf), 0) FROM job_items i WHERE i.job_id = j.id AND i.voided = 0) AS cf,
                (SELECT u.full_name FROM job_drivers jd JOIN users u ON u.id = jd.user_id WHERE jd.job_id = j.id AND jd.is_lead = 1 LIMIT 1) AS lead_name,
                (SELECT GROUP_CONCAT(u.full_name ORDER BY u.full_name SEPARATOR '; ') FROM job_drivers jd JOIN users u ON u.id = jd.user_id WHERE jd.job_id = j.id) AS crew,
                (SELECT signed_at FROM job_signatures s WHERE s.job_id = j.id AND s.kind = 'pickup_customer') AS pickup_signed,
                (SELECT COUNT(*) FROM damage_reports d WHERE d.job_id = j.id AND d.kind = 'damage') AS damages,
                (SELECT COUNT(*) FROM damage_reports d WHERE d.job_id = j.id AND d.kind = 'missing') AS missing,
                (SELECT rating FROM job_feedback f WHERE f.job_id = j.id) AS feedback
           FROM jobs j
          WHERE ${JOB_DAY} BETWEEN ? AND ?
          ORDER BY ${JOB_DAY}, j.id`,
        [from, to]
    );
    const header = [
        'Request #', 'LOT #', 'Customer', 'Phone', 'Email', 'Move date', 'Service type', 'Move type', 'Vehicle', 'Storage in Transit', 'Status',
        'Items', 'CF', 'Est. weight (lbs)', 'Team Lead', 'Crew', 'Pickup signed', 'Completed', 'Damage reports', 'Missing reports', 'Feedback'
    ];
    const lines = rows.map((r) => {
        const cf = Math.round(Number(r.cf) * 10) / 10;
        return [
            r.request_no, r.lot_no, r.customer_name, formatPhone(r.customer_phone), r.customer_email, r.move_day,
            labelOf(SERVICE_TYPES, r.service_type), labelOf(MOVE_TYPES, r.move_type), r.vehicle_type ? labelOf(VEHICLE_TYPES, r.vehicle_type) : '', r.storage_in_transit ? 'Yes' : 'No', r.status,
            r.items, cf, Math.round(cf * LBS_PER_CF), r.lead_name, r.crew, ymd(r.pickup_signed), ymd(r.completed_at), r.damages, r.missing,
            r.feedback === 'good' ? 'Good' : r.feedback === 'bad' ? 'Not good' : ''
        ]
            .map(csvCell)
            .join(',');
    });
    res.set({
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="RELOQ-jobs-${from}-to-${to}.csv"`,
        'Cache-Control': 'private, no-store'
    });
    res.send('\uFEFF' + [header.map(csvCell).join(','), ...lines].join('\r\n'));
});

export default router;
