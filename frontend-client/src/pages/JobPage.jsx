import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, pdfUrl } from '../api/client';
import { fmtCf, fmtDay, fmtLbs, labelOf, STAGE_STATUS, useMeta, WRAPS } from '../lib/jobs';
import ItemSheet from '../components/ItemSheet';
import { ScanSticker } from '../components/QrScanner';
import MaterialsCard from '../components/MaterialsCard';
import SendLink from '../components/SendLink';
import JobHistory from '../components/JobHistory';
import '../styles/Jobs.css';
import '../styles/Stage.css';

const telHref = (phone) => `tel:+1${phone.replace(/\D/g, '')}`;

/** Pagina jobului: detalii, etape, totaluri, inventarul de obiecte și materialele. */
const JobPage = () => {
    const { id } = useParams();
    const { meta, error: metaError } = useMeta();
    const [job, setJob] = useState(null);
    const [canManage, setCanManage] = useState(false);
    const [error, setError] = useState('');
    const [sheet, setSheet] = useState(null);
    const [scan, setScan] = useState(false);
    const [q, setQ] = useState('');
    const [showVoided, setShowVoided] = useState(true);

    useEffect(() => {
        api.job(id)
            .then((d) => {
                setJob(d.job);
                setCanManage(d.canManage);
            })
            .catch((e) => setError(e.message));
    }, [id]);

    const closeSheet = useCallback(() => setSheet(null), []);
    const closeScan = useCallback(() => setScan(false), []);

    const items = useMemo(() => {
        if (!job) return [];
        const s = q.trim().toLowerCase();
        return job.items.filter((i) => (showVoided || !i.voided) && (!s || String(i.stickerNo).includes(s) || i.name.toLowerCase().includes(s)));
    }, [job, q, showVoided]);

    if (error) return <p className="form-error page">{error}</p>;
    if (metaError) return <p className="form-error page">{metaError}</p>;
    if (!job || !meta) return <p className="muted page">Loading…</p>;

    const locked = job.status === 'archived';
    const signed = job.inventoryLocked; // inventarul de la preluare e semnat: doar vizualizare
    const readOnly = locked || signed;
    const nextStage = job.stages.find((s) => s.kind !== 'pickup' && s.status !== 'done');
    const qr = job.stickerType === 'qr';
    // Sticker scanat: obiect nou cu acel număr, sau deschidem obiectul care îl are deja.
    const onScanned = (n) => {
        setScan(false);
        const existing = job.items.find((i) => i.stickerNo === n);
        if (existing) {
            setSheet({ type: 'edit', item: existing, note: `Sticker #${n} is already on this job.` });
        } else {
            setSheet({ type: 'new', stickerNo: n });
        }
    };

    const saveItem = async (data, addNext, photos = []) => {
        let res = sheet.type === 'edit' ? await api.updateItem(job.id, sheet.item.id, data) : await api.addItem(job.id, data);
        setJob(res.job);
        if (photos.length) {
            const created = res.job.items.find((i) => i.stickerNo === data.stickerNo);
            try {
                for (const blob of photos) {
                    res = await api.addPhoto(job.id, created.id, blob);
                    setJob(res.job);
                }
            } catch (e) {
                setSheet({ type: 'edit', item: created });
                throw new Error(`Item saved, but a photo failed: ${e.message}`);
            }
        }
        if (!addNext) setSheet(null);
    };
    const addPhoto = async (item, blob) => setJob((await api.addPhoto(job.id, item.id, blob)).job);
    const deletePhoto = async (photoId) => setJob((await api.deletePhoto(job.id, photoId)).job);
    const voidItem = async (item) => {
        if (!item.voided && !window.confirm(`Void sticker #${item.stickerNo} (${item.name})? It stays on the list, crossed out.`)) return;
        try {
            const res = await api.voidItem(job.id, item.id, !item.voided);
            setJob(res.job);
            setSheet(null);
        } catch (e) {
            setError(e.message);
        }
    };
    const setStatus = async (status) => {
        if (status === 'archived' && !window.confirm('Archive this job? It will be read-only until reopened.')) return;
        try {
            setJob((await api.setJobStatus(job.id, status)).job);
        } catch (e) {
            setError(e.message);
        }
    };

    const wrapLabel = (w) => WRAPS.find((x) => x.key === w)?.label;

    return (
        <section className="page job-page">
            <Link to="/jobs" className="back-link">
                ← Jobs
            </Link>

            <header className="job-head">
                <div>
                    <p className="job-no big">
                        Request #{job.requestNo}
                        {job.lotNo && <small>LOT {job.lotNo}</small>}
                    </p>
                    <h1>{job.customerName}</h1>
                    <div className="job-tags">
                        <span className="tag">{labelOf(meta.serviceTypes, job.serviceType)}</span>
                        <span className="tag">{labelOf(meta.moveTypes, job.moveType)}</span>
                        {job.vehicleType && <span className="tag vehicle">{labelOf(meta.vehicleTypes, job.vehicleType)}</span>}
                        <span className={`tag ${job.storageInTransit ? 'storage' : ''}`}>Storage in Transit: {job.storageInTransit ? 'Yes' : 'No'}</span>
                        {job.status !== 'open' && <span className={`tag status-${job.status}`}>{job.status === 'completed' ? 'Completed' : 'Archived'}</span>}
                    </div>
                </div>
                <div className="row">
                    <a href={pdfUrl(job.id)} target="_blank" rel="noreferrer" className="btn ghost small">
                        Inventory PDF
                    </a>
                    {!locked && (
                        <Link to={`/jobs/${job.id}/edit`} className="btn ghost small">
                            Edit job
                        </Link>
                    )}
                    {canManage &&
                        (locked ? (
                            <button type="button" className="btn ghost small" onClick={() => setStatus('open')}>
                                Reopen
                            </button>
                        ) : (
                            <button type="button" className="btn ghost small" onClick={() => setStatus('archived')}>
                                Archive
                            </button>
                        ))}
                </div>
            </header>

            {signed && (
                <div className="signed-banner">
                    <strong>Pickup inventory signed</strong>
                    <span>
                        Customer: {job.signatures.pickup_customer.name} · Carrier: {job.signatures.pickup_carrier?.name} ·{' '}
                        {new Date(job.signatures.pickup_customer.signedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}
                    </span>
                </div>
            )}

                {signed && !locked && nextStage && (
                    <div className="sign-cta">
                        <div>
                            <strong>Next: {nextStage.label}</strong>
                            <span>
                                {nextStage.status === 'in_progress'
                                    ? `${nextStage.checked} of ${job.totals.items} stickers checked.`
                                    : 'Check every sticker (Bingo) as the items move.'}
                            </span>
                        </div>
                        <Link to={`/jobs/${job.id}/stages/${nextStage.kind}`} className="btn primary">
                            {nextStage.status === 'in_progress' ? 'Continue' : 'Start Bingo'}
                        </Link>
                    </div>
                )}
                {signed && !nextStage && (
                    <div className="signed-banner">
                        <strong>All stages done</strong>
                        <span>Delivered and signed by {job.signatures.delivery_customer?.name || 'the customer'}.</span>
                    </div>
                )}

            {signed && !locked && <SendLink job={job} delivered={job.status === 'completed'} />}

            <div className="job-layout">
                <div className="job-main">
                    <div className="totals">
                        <div>
                            <strong>{job.totals.items}</strong>
                            <span>{job.totals.items === 1 ? 'item' : 'items'}</span>
                        </div>
                        <div>
                            <strong>{fmtCf(job.totals.cf)}</strong>
                            <span>CF</span>
                        </div>
                        <div>
                            <strong>{fmtLbs(job.totals.weight)}</strong>
                            <span>lbs est.</span>
                        </div>
                    </div>

                    <div className="card inventory">
                        <div className="card-head">
                            <h2>Inventory</h2>
                            {!readOnly && (
                                <div className="row">
                                    {qr && (
                                        <button type="button" className="btn primary small" onClick={() => setScan(true)}>
                                            Scan sticker
                                        </button>
                                    )}
                                    <button type="button" className={`btn small ${qr ? 'ghost' : 'primary'}`} onClick={() => setSheet({ type: 'new' })}>
                                        + Add item
                                    </button>
                                </div>
                            )}
                        </div>
                        {job.items.length > 0 && (
                            <div className="inventory-tools">
                                <input type="search" className="search-input" placeholder="Find sticker # or item" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find item" />
                                {job.totals.voided > 0 && (
                                    <label className="check small">
                                        <input type="checkbox" checked={showVoided} onChange={(e) => setShowVoided(e.target.checked)} /> Show voided ({job.totals.voided})
                                    </label>
                                )}
                            </div>
                        )}
                        {job.items.length === 0 ? (
                            <div className="empty">
                                <strong>No items yet</strong>
                                <span>
                                    {qr ? 'QR stickers' : `Stickers start at #${job.stickerStart}`}
                                    {job.stickerColor ? ` (${job.stickerColor})` : ''}.
                                    {qr && !readOnly ? ' Tap “Scan sticker” for the first item.' : ''}
                                </span>
                            </div>
                        ) : (
                            <ul className="item-list">
                                {items.map((i) => (
                                    <li key={i.id} className="item-li">
                                        <button type="button" className={`item-row ${i.voided ? 'voided' : ''}`} onClick={() => setSheet({ type: 'edit', item: i })}>
                                            <span className="sticker">{i.stickerNo}</span>
                                            <span className="item-text">
                                                <strong>{i.name}</strong>
                                                <span className="item-meta">
                                                    {[i.size, i.packedBy, wrapLabel(i.wrap), i.conditions.join(' ')].filter(Boolean).join(' · ') || '—'}
                                                    {i.notes && <em> — {i.notes}</em>}
                                                </span>
                                            </span>
                                            {i.photoIds.length > 0 && (
                                                <span className="item-photos" title={`${i.photoIds.length} photo(s)`} aria-label={`${i.photoIds.length} photo(s)`}>
                                                    <svg viewBox="0 0 24 24" aria-hidden="true">
                                                        <path d="M4 8h3l2-2.5h6L17 8h3v11H4V8zm8 9a4 4 0 100-8 4 4 0 000 8z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
                                                    </svg>
                                                    {i.photoIds.length}
                                                </span>
                                            )}
                                            <span className="item-cf">{i.voided ? 'Void' : `${fmtCf(i.cf)} CF`}</span>
                                        </button>
                                        {!readOnly && (
                                            <button
                                                type="button"
                                                className={`item-void ${i.voided ? 'restore' : ''}`}
                                                onClick={() => voidItem(i)}
                                                aria-label={`${i.voided ? 'Restore' : 'Void'} sticker #${i.stickerNo} ${i.name}`}
                                            >
                                                {i.voided ? 'Restore' : 'Void'}
                                            </button>
                                        )}
                                    </li>
                                ))}
                                {items.length === 0 && <li className="muted small">No match.</li>}
                            </ul>
                        )}
                    </div>

                    {!readOnly && job.totals.items > 0 && (
                        <div className="sign-cta">
                            <div>
                                <strong>Inventory done?</strong>
                                <span>Review it with the customer, then both of you sign.</span>
                            </div>
                            <Link to={`/jobs/${job.id}/sign`} className="btn primary">
                                Review &amp; sign
                            </Link>
                        </div>
                    )}

                    <MaterialsCard meta={meta} materials={job.materials} disabled={readOnly} onSave={async (m) => setJob((await api.saveMaterials(job.id, m)).job)} />
                </div>

                <aside className="job-side">
                    <div className="card">
                        <h2>Verification stages</h2>
                        <ol className="stages">
                            {job.stages.map((s, idx) => {
                                const available = job.stages.slice(0, idx).every((p) => p.status === 'done');
                                const detail =
                                    s.kind === 'pickup'
                                        ? STAGE_STATUS[s.status]
                                        : `${STAGE_STATUS[s.status]}${s.status !== 'pending' ? ` · ${s.checked}/${job.totals.items}` : ''}${s.damages ? ` · ${s.damages} damage` : ''}`;
                                const body = (
                                    <>
                                        <span className="stage-dot" />
                                        <span>
                                            <strong>{s.label}</strong>
                                            <small>{detail}</small>
                                        </span>
                                    </>
                                );
                                return (
                                    <li key={s.id} className={s.status}>
                                        {s.kind === 'pickup' ? (
                                            body
                                        ) : (
                                            <Link to={`/jobs/${job.id}/stages/${s.kind}`} className={`stage-link ${available ? (s.status === 'done' ? 'done-link' : '') : 'locked'}`}>
                                                {body}
                                                <span className="go">{s.status === 'done' ? 'View' : available ? 'Open' : 'Later'}</span>
                                            </Link>
                                        )}
                                    </li>
                                );
                            })}
                        </ol>
                    </div>

                    <div className="card">
                        <h2>Details</h2>
                        <dl className="details">
                            <dt>Move date</dt>
                            <dd>{fmtDay(job.moveDate)}</dd>
                            {job.customerPhone && (
                                <>
                                    <dt>Phone</dt>
                                    <dd>
                                        <a href={telHref(job.customerPhone)}>{job.customerPhone}</a>
                                        {job.customerPhone2 && (
                                            <>
                                                <br />
                                                <a href={telHref(job.customerPhone2)}>{job.customerPhone2}</a>
                                            </>
                                        )}
                                    </dd>
                                </>
                            )}
                            {job.customerEmail && (
                                <>
                                    <dt>Email</dt>
                                    <dd className="break">{job.customerEmail}</dd>
                                </>
                            )}
                            <dt>Pickup</dt>
                            <dd>{job.pickupAddress || '—'}</dd>
                            <dt>Delivery</dt>
                            <dd>{job.deliveryAddress || '—'}</dd>
                            {job.storageInTransit && (
                                <>
                                    <dt>Storage</dt>
                                    <dd>{job.warehouseName || (job.warehouseAddress || job.warehouseUnit ? '—' : <span className="muted">Added at the warehouse</span>)}</dd>
                                    <dt>Address</dt>
                                    <dd>{job.warehouseAddress || '—'}</dd>
                                    <dt>Unit #</dt>
                                    <dd>{job.warehouseUnit || '—'}</dd>
                                </>
                            )}
                            <dt>Stickers</dt>
                            <dd>
                                {job.stickerColor || 'Any color'}, from #{job.stickerStart}
                            </dd>
                        </dl>
                        {job.officeNotes && <p className="office-notes">{job.officeNotes}</p>}
                    </div>

                    <div className="card">
                        <h2>Crew</h2>
                        {job.team.length === 0 ? (
                            <p className="muted small">No one assigned yet.</p>
                        ) : (
                            <ul className="crew">
                                {job.team.map((t) => (
                                    <li key={t.id}>
                                        <strong>{t.fullName}</strong>
                                        {t.lead && <span className="badge driver">Team Lead</span>}
                                        {t.phone && <a href={telHref(t.phone)}>{t.phone}</a>}
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>

                    {canManage && <JobHistory jobId={job.id} version={job} />}
                </aside>
            </div>

            {!readOnly && !sheet && !scan && (
                <button type="button" className="fab" onClick={() => (qr ? setScan(true) : setSheet({ type: 'new' }))}>
                    {qr ? 'Scan sticker' : '+ Add item'}
                </button>
            )}
            {scan && <ScanSticker title="Scan sticker to add an item" onSticker={onScanned} onClose={closeScan} />}

            {sheet && (
                <ItemSheet
                    key={sheet.type + (sheet.item?.id || '') + (sheet.type === 'copy' ? 'c' : '')}
                    mode={sheet}
                    meta={meta}
                    jobId={job.id}
                    readOnly={readOnly}
                    photoIds={sheet.item ? job.items.find((i) => i.id === sheet.item.id)?.photoIds : []}
                    onAddPhoto={addPhoto}
                    onDeletePhoto={deletePhoto}
                    nextSticker={job.nextSticker}
                    qr={qr}
                    onSave={saveItem}
                    onVoid={voidItem}
                    onDuplicate={(item) => setSheet({ type: 'copy', item })}
                    onClose={closeSheet}
                />
            )}
        </section>
    );
};

export default JobPage;
