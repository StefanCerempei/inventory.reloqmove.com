import React, { useEffect, useMemo, useState } from 'react';
import { api, jobsCsvUrl } from '../api/client';
import { fmtCf, fmtLbs } from '../lib/jobs';
import '../styles/Jobs.css';
import '../styles/Office.css';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n) => String(n).padStart(2, '0');
const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** Rapoarte: pe lună, pe șofer, timpi medii, feedback și export CSV. */
const ReportsPage = () => {
    const thisYear = new Date().getFullYear();
    const [year, setYear] = useState(thisYear);
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    const [from, setFrom] = useState(`${thisYear}-01-01`);
    const [to, setTo] = useState(today());

    useEffect(() => {
        setData(null);
        setError('');
        api.reportSummary(year).then(setData).catch((e) => setError(e.message));
    }, [year]);

    const total = useMemo(() => {
        if (!data) return null;
        return data.byMonth.reduce(
            (t, m) => ({ jobs: t.jobs + m.jobs, completed: t.completed + m.completed, items: t.items + m.items, cf: t.cf + m.cf, weight: t.weight + m.weight, damages: t.damages + m.damages, missing: t.missing + m.missing }),
            { jobs: 0, completed: 0, items: 0, cf: 0, weight: 0, damages: 0, missing: 0 }
        );
    }, [data]);

    const fb = data?.feedback;
    const fbTotal = fb ? fb.good + fb.bad : 0;

    return (
        <section className="page">
            <div className="page-head">
                <div>
                    <h1>Reports</h1>
                    <p className="muted">Jobs by move date. Damage counts include missing items reported at delivery.</p>
                </div>
                <label className="year-pick">
                    <span className="sr-only">Year</span>
                    <select value={year} onChange={(e) => setYear(Number(e.target.value))}>
                        {[0, 1, 2, 3].map((i) => (
                            <option key={i} value={thisYear - i}>
                                {thisYear - i}
                            </option>
                        ))}
                    </select>
                </label>
            </div>
            {error && <p className="form-error">{error}</p>}
            {!data ? (
                !error && <p className="muted">Loading…</p>
            ) : (
                <>
                    <div className="report-kpis">
                        <div>
                            <span>Jobs</span>
                            <strong>{total.jobs}</strong>
                            <small>{total.completed} completed</small>
                        </div>
                        <div>
                            <span>Volume</span>
                            <strong>{fmtCf(total.cf)} CF</strong>
                            <small>~{fmtLbs(total.weight)} lbs · {total.items} items</small>
                        </div>
                        <div>
                            <span>Avg. pickup</span>
                            <strong>{data.times.avgPickupMinutes === null ? '—' : `${data.times.avgPickupMinutes} min`}</strong>
                            <small>inventory start → signed</small>
                        </div>
                        <div>
                            <span>Avg. in transit</span>
                            <strong>{data.times.avgTransitHours === null ? '—' : `${data.times.avgTransitHours} h`}</strong>
                            <small>pickup → delivered</small>
                        </div>
                        <div>
                            <span>Feedback</span>
                            <strong>{fbTotal ? `${Math.round((fb.good / fbTotal) * 100)}% good` : '—'}</strong>
                            <small>
                                {fb.good} good · {fb.bad} not good
                            </small>
                        </div>
                    </div>

                    <div className="card">
                        <h2>By month</h2>
                        <div className="table-wrap">
                            <table className="report-table">
                                <thead>
                                    <tr>
                                        <th>Month</th>
                                        <th>Jobs</th>
                                        <th>Done</th>
                                        <th>Items</th>
                                        <th>CF</th>
                                        <th>Lbs</th>
                                        <th>Damage</th>
                                        <th>Missing</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {data.byMonth.map((m) => (
                                        <tr key={m.month} className={m.jobs ? '' : 'zero'}>
                                            <td>{MONTHS[m.month - 1]}</td>
                                            <td>{m.jobs}</td>
                                            <td>{m.completed}</td>
                                            <td>{m.items}</td>
                                            <td>{fmtCf(m.cf)}</td>
                                            <td>{fmtLbs(m.weight)}</td>
                                            <td className={m.damages ? 'warn' : ''}>{m.damages}</td>
                                            <td className={m.missing ? 'bad' : ''}>{m.missing}</td>
                                        </tr>
                                    ))}
                                </tbody>
                                <tfoot>
                                    <tr>
                                        <td>Total</td>
                                        <td>{total.jobs}</td>
                                        <td>{total.completed}</td>
                                        <td>{total.items}</td>
                                        <td>{fmtCf(total.cf)}</td>
                                        <td>{fmtLbs(total.weight)}</td>
                                        <td>{total.damages}</td>
                                        <td>{total.missing}</td>
                                    </tr>
                                </tfoot>
                            </table>
                        </div>
                    </div>

                    <div className="card">
                        <h2>By lead driver</h2>
                        {data.drivers.length === 0 ? (
                            <p className="muted">No jobs with a lead driver this year.</p>
                        ) : (
                            <div className="table-wrap">
                                <table className="report-table">
                                    <thead>
                                        <tr>
                                            <th>Driver</th>
                                            <th>Jobs</th>
                                            <th>Damage</th>
                                            <th>Missing</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {data.drivers.map((d) => (
                                            <tr key={d.id}>
                                                <td>{d.name}</td>
                                                <td>{d.jobs}</td>
                                                <td className={d.damages ? 'warn' : ''}>{d.damages}</td>
                                                <td className={d.missing ? 'bad' : ''}>{d.missing}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                </>
            )}

            <div className="card">
                <h2>Export jobs (CSV)</h2>
                <p className="muted">Opens in Excel or Google Sheets. One row per job, by move date.</p>
                <div className="csv-row">
                    <label className="field">
                        <span>From</span>
                        <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
                    </label>
                    <label className="field">
                        <span>To</span>
                        <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
                    </label>
                    <a className={`btn primary${from && to ? '' : ' disabled'}`} href={from && to ? jobsCsvUrl(from, to) : undefined} download>
                        Download CSV
                    </a>
                </div>
            </div>
        </section>
    );
};

export default ReportsPage;
