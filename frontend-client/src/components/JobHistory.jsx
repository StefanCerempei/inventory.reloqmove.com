import React, { useEffect, useState } from 'react';
import { api } from '../api/client';

const fmtWhen = (iso) =>
    new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));

/** Istoricul jobului (birou): cine a făcut ce și când. Se încarcă la deschidere. */
const JobHistory = ({ jobId, version }) => {
    const [open, setOpen] = useState(false);
    const [rows, setRows] = useState(null);
    const [error, setError] = useState('');
    const [all, setAll] = useState(false);

    useEffect(() => {
        if (!open) return undefined;
        let alive = true;
        api.jobHistory(jobId)
            .then((d) => alive && setRows(d.history))
            .catch((e) => alive && setError(e.message));
        return () => {
            alive = false;
        };
    }, [open, jobId, version]);

    const shown = rows ? (all ? rows : rows.slice(0, 12)) : [];
    return (
        <div className="card history-card">
            <button type="button" className="history-toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
                <h2>History</h2>
                <span className="muted small">{open ? 'Hide' : 'Who changed what, and when'}</span>
            </button>
            {open &&
                (error ? (
                    <p className="form-error">{error}</p>
                ) : !rows ? (
                    <p className="muted small">Loading…</p>
                ) : rows.length === 0 ? (
                    <p className="muted small">Nothing recorded yet.</p>
                ) : (
                    <>
                        <ol className="history">
                            {shown.map((r) => (
                                <li key={r.id}>
                                    <span className="history-text">{r.text}</span>
                                    <span className="history-meta">
                                        {r.by} · {fmtWhen(r.at)}
                                    </span>
                                </li>
                            ))}
                        </ol>
                        {rows.length > 12 && (
                            <button type="button" className="btn ghost small" onClick={() => setAll((a) => !a)}>
                                {all ? 'Show less' : `Show all ${rows.length}`}
                            </button>
                        )}
                    </>
                ))}
        </div>
    );
};

export default JobHistory;
