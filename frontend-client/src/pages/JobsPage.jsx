import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { fmtCf, fmtDay, labelOf, useMeta } from '../lib/jobs';
import '../styles/Jobs.css';

const FILTERS = [
    ['active', 'Active'],
    ['completed', 'Completed'],
    ['archived', 'Archived']
];

/** My Jobs (șofer) / toate joburile (birou), cu căutare după client, Request #, LOT # sau sticker. */
const JobsPage = () => {
    const { user } = useAuth();
    const { meta } = useMeta();
    const office = user.role !== 'driver';
    const [jobs, setJobs] = useState(null);
    const [q, setQ] = useState('');
    const [status, setStatus] = useState('active');
    const [error, setError] = useState('');
    // Arhivare rapidă din listă (doar biroul), cu „Undo” câteva secunde
    const [toast, setToast] = useState(null); // { job, to }
    const [busyId, setBusyId] = useState(null);
    useEffect(() => setToast(null), [status]); // „Undo” doar în lista în care s-a arhivat
    useEffect(() => {
        if (!toast) return undefined;
        const t = setTimeout(() => setToast(null), 6000);
        return () => clearTimeout(t);
    }, [toast]);
    const changeStatus = async (job, to, { undo = false } = {}) => {
        setBusyId(job.id);
        setError('');
        try {
            await api.setJobStatus(job.id, to);
            if (undo) {
                // înapoi în lista curentă, pe locul lui
                setJobs((list) => (list && !list.some((j) => j.id === job.id) ? [...list, job].sort((a, b) => (b.moveDate || '').localeCompare(a.moveDate || '') || b.id - a.id) : list));
                setToast(null);
            } else {
                setJobs((list) => list?.filter((j) => j.id !== job.id));
                setToast({ job, to });
            }
        } catch (e) {
            setError(e.message);
        } finally {
            setBusyId(null);
        }
    };

    useEffect(() => {
        let alive = true;
        const t = setTimeout(() => {
            api.jobs({ q, status })
                .then((d) => alive && setJobs(d.jobs))
                .catch((e) => alive && setError(e.message));
        }, q ? 250 : 0);
        return () => {
            alive = false;
            clearTimeout(t);
        };
    }, [q, status]);

    return (
        <section className="page">
            {toast && (
                <div className="toast" role="status">
                    <span>
                        Job #{toast.job.requestNo} {toast.to === 'archived' ? 'archived' : 'restored'}.
                    </span>
                    <button type="button" onClick={() => changeStatus(toast.job, toast.job.status === 'archived' ? 'archived' : 'open', { undo: true })}>
                        Undo
                    </button>
                </div>
            )}
            <div className="page-head">
                <div>
                    <h1>{office ? 'Jobs' : 'My Jobs'}</h1>
                    <p className="muted">{office ? 'All inventory jobs.' : 'The jobs assigned to you.'}</p>
                </div>
                <Link to="/jobs/new" className="btn primary">
                    + New job
                </Link>
            </div>

            <div className="jobs-toolbar">
                <input
                    type="search"
                    className="search-input"
                    placeholder="Name, Request #, LOT #, sticker"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    aria-label="Search jobs"
                />
                <div className="segmented compact" role="tablist" aria-label="Status">
                    {FILTERS.map(([k, l]) => (
                        <button key={k} type="button" role="tab" aria-selected={status === k} className={status === k ? 'on' : ''} onClick={() => setStatus(k)}>
                            {l}
                        </button>
                    ))}
                </div>
            </div>

            {error && <p className="form-error">{error}</p>}
            {!jobs ? (
                <p className="muted">Loading…</p>
            ) : jobs.length === 0 ? (
                <div className="empty">
                    <strong>{q ? 'Nothing found' : 'No jobs here yet'}</strong>
                    <span>{q ? 'Try another name or number.' : 'Tap “New job” to start an inventory.'}</span>
                </div>
            ) : (
                <ul className="job-list">
                    {jobs.map((j) => (
                        <li key={j.id} className={office ? 'job-li has-action' : 'job-li'}>
                            <Link to={`/jobs/${j.id}`} className={`job-card ${j.status}`}>
                                <div className="job-card-top">
                                    <span className="job-no">
                                        #{j.requestNo}
                                        {j.lotNo && <small>LOT {j.lotNo}</small>}
                                    </span>
                                    <span className="job-date">{fmtDay(j.moveDate)}</span>
                                </div>
                                <strong className="job-customer">{j.customerName}</strong>
                                {(j.pickupAddress || j.deliveryAddress) && (
                                    <span className="job-route">
                                        {j.pickupAddress || '—'} <span aria-hidden="true">→</span> {j.deliveryAddress || '—'}
                                    </span>
                                )}
                                <div className="job-tags">
                                    <span className="tag">{labelOf(meta?.serviceTypes, j.serviceType)}</span>
                                    <span className="tag">{labelOf(meta?.moveTypes, j.moveType)}</span>
                                    {j.vehicleType && <span className="tag">{labelOf(meta?.vehicleTypes, j.vehicleType)}</span>}
                                    {j.storageInTransit && <span className="tag storage">Storage</span>}
                                    {j.status !== 'open' && <span className={`tag status-${j.status}`}>{j.status === 'completed' ? 'Completed' : 'Archived'}</span>}
                                </div>
                                <div className="job-card-bottom">
                                    <span className="stage-dots" aria-label="Verification stages">
                                        {j.stages.map((s) => (
                                            <span key={s.kind} className={`dot ${s.status}`} title={`${s.label}: ${s.status.replace('_', ' ')}`} />
                                        ))}
                                    </span>
                                    <span className="job-totals">
                                        {j.totals.items} {j.totals.items === 1 ? 'item' : 'items'} · {fmtCf(j.totals.cf)} CF
                                    </span>
                                    {office && j.team.length > 0 && <span className="job-team">{j.team.find((t) => t.lead)?.fullName || j.team[0].fullName}</span>}
                                </div>
                            </Link>
                            {office && (
                                <button
                                    type="button"
                                    className={`job-quick ${j.status === 'archived' ? 'restore' : ''}`}
                                    disabled={busyId === j.id}
                                    onClick={() => changeStatus(j, j.status === 'archived' ? 'open' : 'archived')}
                                    aria-label={`${j.status === 'archived' ? 'Restore' : 'Archive'} job #${j.requestNo}`}
                                >
                                    {j.status === 'archived' ? (
                                        'Restore'
                                    ) : (
                                        <>
                                            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                                <rect x="3" y="4" width="18" height="5" rx="1" />
                                                <path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4" />
                                            </svg>
                                            Archive
                                        </>
                                    )}
                                </button>
                            )}
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
};

export default JobsPage;
