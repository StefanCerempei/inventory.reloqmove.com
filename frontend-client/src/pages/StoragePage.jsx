import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { fmtCf } from '../lib/jobs';
import '../styles/Jobs.css';
import '../styles/Stage.css';

const fmtDate = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/** Depozitul: joburile cu obiecte în depozit, de când, câte obiecte, alertă înainte de termenul de 6 luni. */
const StoragePage = () => {
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    useEffect(() => {
        api.storage().then(setData).catch((e) => setError(e.message));
    }, []);

    const alerts = data ? data.jobs.filter((j) => j.alert).length : 0;

    return (
        <section className="page">
            <div className="page-head">
                <div>
                    <h1>Storage</h1>
                    <p className="muted">
                        Jobs with items in the warehouse. Limit: 6 months; alert {data?.alertDays || 30} days before.
                    </p>
                </div>
            </div>
            {error && <p className="form-error">{error}</p>}
            {!data ? (
                <p className="muted">Loading…</p>
            ) : data.jobs.length === 0 ? (
                <div className="empty">
                    <strong>Nothing in storage</strong>
                    <span>Jobs appear here after Warehouse Unloading is closed.</span>
                </div>
            ) : (
                <>
                    {alerts > 0 && (
                        <p className="notice">
                            {alerts} job{alerts > 1 ? 's are' : ' is'} close to or past the 6-month storage limit.
                        </p>
                    )}
                    <ul className="storage-list">
                        {data.jobs.map((j) => (
                            <li key={j.id}>
                                <Link to={`/jobs/${j.id}`} className={`storage-row ${j.alert || ''}`}>
                                    <span className="storage-main">
                                        <span className="job-no">
                                            #{j.requestNo}
                                            {j.lotNo && <small>LOT {j.lotNo}</small>}
                                        </span>
                                        <strong className="job-customer">{j.customerName}</strong>
                                        <span className="muted small">
                                            In since {fmtDate(j.storedAt)} · {j.items} {j.items === 1 ? 'item' : 'items'} · {fmtCf(j.cf)} CF
                                            {j.loadingStarted ? ' · loading out now' : ''}
                                        </span>
                                    </span>
                                    <span className="storage-days">
                                        <strong>{j.days} days</strong>
                                        <span>{j.daysLeft < 0 ? `${-j.daysLeft} days over the limit` : `${j.daysLeft} days left`}</span>
                                    </span>
                                </Link>
                            </li>
                        ))}
                    </ul>
                </>
            )}
        </section>
    );
};

export default StoragePage;
