import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { fmtCf } from '../lib/jobs';
import '../styles/Jobs.css';
import '../styles/Stage.css';

const norm = (v) => String(v || '').toLowerCase();
const digits = (v) => String(v || '').replace(/\D/g, '');

/** Caută după nume, Request #, LOT #, telefon, adresă, obiecte sau numărul stickerului. */
function matches(j, q) {
    const words = norm(q).split(/\s+/).filter(Boolean);
    const hay = norm([j.customerName, j.requestNo, j.lotNo, j.customerPhone, j.deliveryAddress, j.itemList, j.warehouseName, j.warehouseAddress, j.warehouseUnit].join(' '));
    const phone = digits(j.customerPhone);
    return words.every((w) => hay.includes(w.replace(/^#/, '')) || (digits(w).length >= 3 && phone.includes(digits(w))));
}

const fmtDate = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/** Depozitul: joburile cu obiecte în depozit, de când și de câte zile, câte obiecte. Fără limită de timp. */
const StoragePage = () => {
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    const [q, setQ] = useState('');
    const shown = useMemo(() => (data ? (q.trim() ? data.jobs.filter((j) => matches(j, q)) : data.jobs) : []), [data, q]);
    useEffect(() => {
        api.storage().then(setData).catch((e) => setError(e.message));
    }, []);

    return (
        <section className="page">
            <div className="page-head">
                <div>
                    <h1>Storage</h1>
                    <p className="muted">
                        Jobs with items in the warehouse and how many days they have been there.
                    </p>
                </div>
            </div>
            {data && data.jobs.length > 0 && (
                <div className="jobs-toolbar">
                    <input
                        type="search"
                        className="search-input"
                        placeholder="Name, Request #, LOT #, unit, phone, item or sticker"
                        value={q}
                        onChange={(e) => setQ(e.target.value)}
                        aria-label="Search storage"
                    />
                </div>
            )}
            {error && <p className="form-error">{error}</p>}
            {!data ? (
                <p className="muted">Loading…</p>
            ) : data.jobs.length === 0 ? (
                <div className="empty">
                    <strong>Nothing in storage</strong>
                    <span>Jobs appear here after Warehouse Unloading is closed.</span>
                </div>
            ) : shown.length === 0 ? (
                <div className="empty">
                    <strong>No matches</strong>
                    <span>Nothing in storage matches “{q.trim()}”.</span>
                </div>
            ) : (
                <>
                    <ul className="storage-list">
                        {shown.map((j) => (
                            <li key={j.id}>
                                <Link to={`/jobs/${j.id}`} className="storage-row">
                                    <span className="storage-main">
                                        <span className="job-no">
                                            #{j.requestNo}
                                            {j.lotNo && <small>LOT {j.lotNo}</small>}
                                        </span>
                                        <strong className="job-customer">{j.customerName}</strong>
                                        {(j.warehouseName || j.warehouseUnit || j.warehouseAddress) && (
                                            <span className="storage-where">
                                                {[j.warehouseName, j.warehouseUnit && `Unit #${j.warehouseUnit}`, j.warehouseAddress].filter(Boolean).join(' · ')}
                                            </span>
                                        )}
                                        <span className="muted small">
                                            In since {fmtDate(j.storedAt)} · {j.items} {j.items === 1 ? 'item' : 'items'} · {fmtCf(j.cf)} CF
                                            {j.loadingStarted ? ' · loading out now' : ''}
                                        </span>
                                    </span>
                                    <span className="storage-days">
                                        <strong>{j.days === 0 ? 'Today' : `${j.days} ${j.days === 1 ? 'day' : 'days'}`}</strong>
                                        <span>in the warehouse</span>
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
