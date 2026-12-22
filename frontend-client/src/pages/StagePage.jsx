import React, { useCallback, useEffect, useRef, useState } from 'react';
import AddressInput from '../components/AddressInput';
import { Link, useParams } from 'react-router-dom';
import { api, bingoPdfUrl, damagePhotoUrl } from '../api/client';
import { useAuth } from '../context/AuthContext';
import QrScanner, { stickerFromQr } from '../components/QrScanner';
import SignaturePad from '../components/SignaturePad';
import DeliveryFinish from '../components/DeliveryFinish';
import SendLink from '../components/SendLink';
import { compressImage } from '../utils/photos';
import '../styles/Jobs.css';
import '../styles/Stage.css';

const fmtTime = (iso) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const buzz = (pattern) => {
    try {
        navigator.vibrate?.(pattern);
    } catch {
        // fără vibrație
    }
};

/** Raportarea unei daune: stickerul (opțional), descrierea și până la 3 poze. */
const DamageSheet = ({ job, kind, onDone, onClose }) => {
    const [stickerNo, setStickerNo] = useState('');
    const [description, setDescription] = useState('');
    const [photos, setPhotos] = useState([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const fileRef = useRef(null);
    const item = job.items.find((i) => String(i.stickerNo) === stickerNo.trim());

    useEffect(() => () => photos.forEach((p) => URL.revokeObjectURL(p.url)), []); // eslint-disable-line react-hooks/exhaustive-deps

    const choose = async (e) => {
        const files = [...(e.target.files || [])].slice(0, 3 - photos.length);
        e.target.value = '';
        try {
            for (const f of files) {
                const blob = await compressImage(f);
                setPhotos((list) => [...list, { blob, url: URL.createObjectURL(blob) }]);
            }
        } catch (err) {
            setError(err.message);
        }
    };

    const save = async () => {
        if (description.trim().length < 3) return setError('Describe the damage.');
        if (stickerNo.trim() && !item) return setError(`#${stickerNo} is not on this inventory.`);
        setBusy(true);
        setError('');
        try {
            const res = await api.addDamage(job.id, kind, { stickerNo: stickerNo.trim() ? Number(stickerNo) : null, description: description.trim() });
            let state = res.state;
            for (const p of photos) state = (await api.addDamagePhoto(job.id, kind, res.damageId, p.blob)).state;
            onDone(state);
        } catch (err) {
            setError(err.message);
            setBusy(false);
        }
    };

    return (
        <div className="sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
            <div className="sheet" role="dialog" aria-modal="true" aria-label="Report damage">
                <div className="sheet-head">
                    <h2>Report damage</h2>
                    <button type="button" className="btn ghost small" onClick={onClose}>
                        Close
                    </button>
                </div>
                <div className="sheet-body form">
                    <label className="field">
                        <span>Sticker # (leave empty if it’s not an item)</span>
                        <input type="number" inputMode="numeric" value={stickerNo} onChange={(e) => setStickerNo(e.target.value)} />
                        {item && <small className="muted">{item.name}</small>}
                    </label>
                    <label className="field">
                        <span>What happened?</span>
                        <textarea rows={3} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />
                    </label>
                    <div className="field">
                        <span>Photos ({photos.length}/3)</span>
                        <div className="photo-row">
                            {photos.map((p, i) => (
                                <div key={p.url} className="photo-thumb">
                                    <img src={p.url} alt="Damage" />
                                    <button type="button" aria-label="Remove photo" onClick={() => setPhotos((l) => l.filter((_, j) => j !== i))}>
                                        ×
                                    </button>
                                </div>
                            ))}
                            {photos.length < 3 && (
                                <button type="button" className="photo-add" onClick={() => fileRef.current?.click()}>
                                    + Photo
                                </button>
                            )}
                        </div>
                        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={choose} />
                    </div>
                    {error && <p className="form-error">{error}</p>}
                    <div className="sheet-actions">
                        <button type="button" className="btn primary" disabled={busy} onClick={save}>
                            {busy ? 'Saving…' : 'Save damage report'}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

/** Închiderea etapei: cine predă și cine primește, ambele semnături. */
const CloseStage = ({ state, onClosed }) => {
    const { user } = useAuth();
    const { job, stage } = state;
    const delivery = stage.kind === 'delivery';
    const labels = delivery ? { handed: 'Delivery – Carrier (driver)', received: 'Delivery – Customer' } : stage.handover;
    const [handedName, setHandedName] = useState(stage.kind === 'warehouse_out' ? '' : user.fullName);
    const [receivedName, setReceivedName] = useState(delivery ? job.customerName : stage.kind === 'warehouse_out' ? user.fullName : '');
    const [handedSigned, setHandedSigned] = useState(false);
    const [receivedSigned, setReceivedSigned] = useState(false);
    const [acceptMissing, setAcceptMissing] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const handedPad = useRef(null);
    const receivedPad = useRef(null);
    const missing = state.missing.length;
    const ready = handedName.trim().length >= 2 && receivedName.trim().length >= 2 && handedSigned && receivedSigned && (!missing || acceptMissing);

    const submit = async () => {
        setBusy(true);
        setError('');
        try {
            const res = await api.completeStage(job.id, stage.kind, {
                handedName: handedName.trim(),
                handedSignature: handedPad.current?.toDataURL(),
                receivedName: receivedName.trim(),
                receivedSignature: receivedPad.current?.toDataURL(),
                acceptMissing
            });
            onClosed(res.state);
        } catch (e) {
            setError(e.message);
            setBusy(false);
        }
    };

    return (
        <div className="card form close-stage">
            <h2>{delivery ? 'Finish delivery' : 'Close this stage'}</h2>
            {missing > 0 && (
                <label className="agree warn">
                    <input type="checkbox" checked={acceptMissing} onChange={(e) => setAcceptMissing(e.target.checked)} />
                    <span>
                        Close with <strong>{missing}</strong> item{missing > 1 ? 's' : ''} not verified ({state.missing.map((n) => `#${n}`).join(', ')}). This is noted in the PDF.
                    </span>
                </label>
            )}
            <div className="field">
                <span>{labels.handed}</span>
                <input value={handedName} onChange={(e) => setHandedName(e.target.value)} placeholder="Full name" aria-label={`${labels.handed} name`} />
            </div>
            <SignaturePad ref={handedPad} onChange={setHandedSigned} height={150} />
            {delivery && (
                <>
                    <p className="muted small">Hand the phone to the customer.</p>
                    <p className="agreement">{state.deliveryAgreement}</p>
                </>
            )}
            <div className="field">
                <span>{labels.received}</span>
                <input value={receivedName} onChange={(e) => setReceivedName(e.target.value)} placeholder="Full name" aria-label={`${labels.received} name`} />
            </div>
            <SignaturePad ref={receivedPad} onChange={setReceivedSigned} height={150} />
            {error && <p className="form-error">{error}</p>}
            <button type="button" className="btn primary block sign-submit" disabled={!ready || busy} onClick={submit}>
                {busy ? 'Saving…' : delivery ? 'Sign & complete job' : 'Sign & close stage'}
            </button>
        </div>
    );
};

/** Bingo: verificarea fiecărui sticker la o etapă (scanare QR sau tastatură), daune, închidere. */
/** Warehouse Unloading: echipa completează aici detaliile depozitului (Storage, Address, Unit #). */
const WarehouseCard = ({ job, onSaved }) => {
    const empty = !job.warehouseName && !job.warehouseAddress && !job.warehouseUnit;
    const [editing, setEditing] = useState(empty);
    const [f, setF] = useState({ warehouseName: job.warehouseName, warehouseAddress: job.warehouseAddress, warehouseUnit: job.warehouseUnit });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
    const save = async (e) => {
        e.preventDefault();
        if (!f.warehouseName.trim() && !f.warehouseAddress.trim() && !f.warehouseUnit.trim()) return setError('Fill in at least one detail.');
        setBusy(true);
        setError('');
        try {
            await api.saveWarehouse(job.id, f);
            await onSaved();
            setEditing(false);
        } catch (err) {
            setError(err.message);
        } finally {
            setBusy(false);
        }
    };
    if (!editing)
        return (
            <div className="card warehouse-card">
                <div className="card-head">
                    <h2>Warehouse</h2>
                    <button type="button" className="btn ghost small" onClick={() => setEditing(true)}>
                        Edit
                    </button>
                </div>
                <p className="warehouse-line">
                    <strong>{job.warehouseName || 'Storage'}</strong>
                    {job.warehouseUnit && <span className="tag">Unit #{job.warehouseUnit}</span>}
                </p>
                {job.warehouseAddress && <p className="muted small">{job.warehouseAddress}</p>}
            </div>
        );
    return (
        <form className={`card form warehouse-card ${empty ? 'needs' : ''}`} onSubmit={save} noValidate>
            <h2>Warehouse details</h2>
            {empty && <p className="muted small">Add where the items are stored.</p>}
            <div className="grid-2">
                <label className="field">
                    <span>Storage</span>
                    <input value={f.warehouseName} onChange={set('warehouseName')} placeholder="e.g. RELOQ Warehouse" autoComplete="off" />
                </label>
                <label className="field">
                    <span>Unit #</span>
                    <input value={f.warehouseUnit} onChange={set('warehouseUnit')} placeholder="e.g. 214" autoComplete="off" />
                </label>
            </div>
            <label className="field">
                <span>Address</span>
                <AddressInput value={f.warehouseAddress} onChange={set('warehouseAddress')} />
            </label>
            {error && <p className="form-error">{error}</p>}
            <div className="row">
                <button type="submit" className="btn primary" disabled={busy}>
                    {busy ? 'Saving…' : 'Save warehouse details'}
                </button>
                {!empty && (
                    <button type="button" className="btn ghost" onClick={() => setEditing(false)}>
                        Cancel
                    </button>
                )}
            </div>
        </form>
    );
};

const StagePage = () => {
    const { id, kind } = useParams();
    const [state, setState] = useState(null);
    const [error, setError] = useState('');
    const [input, setInput] = useState('');
    const [feedback, setFeedback] = useState(null); // { type: 'ok' | 'error', text }
    const [scanning, setScanning] = useState(false);
    const [stranger, setStranger] = useState(null); // sticker care nu e în inventarul de la preluare
    const [damageOpen, setDamageOpen] = useState(false);
    const [showClose, setShowClose] = useState(false);
    const busyRef = useRef(false);
    const inputRef = useRef(null);

    const load = useCallback(() => api.stage(id, kind).then(setState), [id, kind]);
    useEffect(() => {
        load().catch((e) => setError(e.message));
    }, [load]);

    // Mai mulți oameni pot verifica deodată: reîmprospătăm progresul la câteva secunde.
    const open = state && state.stage.status !== 'done' && !state.blockedBy && state.job.status !== 'archived';
    useEffect(() => {
        if (!open) return;
        const t = setInterval(() => {
            if (document.visibilityState === 'visible' && !busyRef.current) load().catch(() => {});
        }, 6000);
        return () => clearInterval(t);
    }, [open, load]);

    const check = async (stickerNo, method) => {
        if (!stickerNo || busyRef.current) return;
        busyRef.current = true;
        try {
            const res = await api.stageCheck(id, kind, stickerNo, method);
            setState(res.state);
            setFeedback({ type: 'ok', text: `#${res.stickerNo} ${res.name}` });
            buzz(40);
        } catch (e) {
            if (e.data?.state) setState(e.data.state);
            setFeedback({ type: 'error', text: e.message });
            if (e.data?.result === 'unknown' || e.data?.result === 'voided') {
                setStranger({ stickerNo: e.data.stickerNo || stickerNo, result: e.data.result, text: e.message });
                buzz([300, 100, 300, 100, 300]);
            } else buzz([90, 60, 90]);
        } finally {
            busyRef.current = false;
        }
    };

    const submitInput = (e) => {
        e.preventDefault();
        const n = Number(input);
        if (n > 0) check(n, 'manual');
        setInput('');
        inputRef.current?.focus();
    };

    const uncheck = async (stickerNo) => {
        if (!window.confirm(`Uncheck #${stickerNo}?`)) return;
        try {
            setState((await api.stageUncheck(id, kind, stickerNo)).state);
            setFeedback({ type: 'ok', text: `#${stickerNo} unchecked.` });
        } catch (e) {
            setFeedback({ type: 'error', text: e.message });
        }
    };

    const checkAll = async () => {
        const left = state.total - state.checkedCount;
        if (!window.confirm(`Check all ${left} remaining item${left > 1 ? 's' : ''}? Only do this if you have seen every item.`)) return;
        try {
            const res = await api.stageCheckAll(id, kind);
            setState(res.state);
            setFeedback({ type: 'ok', text: `${res.added} item(s) checked.` });
        } catch (e) {
            setFeedback({ type: 'error', text: e.message });
        }
    };

    const removeDamage = async (d) => {
        if (!window.confirm('Delete this damage report?')) return;
        try {
            setState((await api.deleteDamage(id, kind, d.id)).state);
        } catch (e) {
            setFeedback({ type: 'error', text: e.message });
        }
    };

    if (error) return <p className="form-error page">{error}</p>;
    if (!state) return <p className="muted page">Loading…</p>;

    const { job, stage } = state;
    const done = stage.status === 'done';
    const checked = new Set(state.checkedIds);
    const active = job.items.filter((i) => !i.voided);
    const pct = state.total ? Math.round((state.checkedCount / state.total) * 100) : 0;
    const qrJob = state.job.stickerType === 'qr';
    const complete = state.total > 0 && state.checkedCount === state.total;

    return (
        <section className="page narrow stage-page">
            <Link to={`/jobs/${job.id}`} className="back-link">
                ← Request #{job.requestNo}
            </Link>
            <div className="stage-head">
                <div>
                    <h1>{stage.label}</h1>
                    <p className="muted">
                        {job.customerName}
                        {job.lotNo ? ` · LOT ${job.lotNo}` : ''}
                    </p>
                </div>
                <a href={bingoPdfUrl(job.id, kind)} target="_blank" rel="noreferrer" className="btn ghost small">
                    Bingo PDF
                </a>
            </div>

            {state.blockedBy && (
                <div className="notice">
                    Finish <strong>{state.blockedBy}</strong> first.{' '}
                    {state.blockedBy === 'Pickup / Loading' && <Link to={`/jobs/${job.id}`} className="btn ghost small">Open the inventory</Link>}
                </div>
            )}
            {done && (
                <div className="signed-banner">
                    <strong>{kind === 'delivery' ? 'Delivered · job completed' : 'Stage closed'}</strong>
                    {state.signoff && (
                        <span>
                            {state.signoff.handedName} → {state.signoff.receivedName} · {new Date(state.signoff.signedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}
                            {state.signoff.missingCount ? ` · ${state.signoff.missingCount} not verified` : ''}
                        </span>
                    )}
                </div>
            )}

            {kind === 'warehouse_in' && job.storageInTransit && !state.blockedBy && job.status !== 'archived' && <WarehouseCard key={job.id} job={job} onSaved={load} />}

            <div className={`progress-card ${complete ? 'complete' : ''}`}>
                <div className="progress-numbers">
                    <strong>{state.checkedCount}</strong>
                    <span>/ {state.total}</span>
                    <em>{complete ? 'All items verified' : `${state.total - state.checkedCount} left`}</em>
                </div>
                <div className="progress-bar" role="progressbar" aria-valuenow={state.checkedCount} aria-valuemin={0} aria-valuemax={state.total}>
                    <span style={{ width: `${pct}%` }} />
                </div>
            </div>

            {open && (
                <div className="card check-card">
                    {qrJob && !scanning && (
                        <button type="button" className="btn primary block scan-main" onClick={() => setScanning(true)}>
                            {state.checkedCount ? 'Scan next sticker' : 'Scan sticker with camera'}
                        </button>
                    )}
                    {scanning && (
                        <QrScanner
                            onCode={(text) => {
                                // Un cod citit = camera se închide; pentru următorul sticker se deschide din nou.
                                setScanning(false);
                                const n = stickerFromQr(text);
                                if (n) check(n, 'scan');
                                else setFeedback({ type: 'error', text: 'This QR code has no sticker number.' });
                            }}
                            onClose={() => setScanning(false)}
                        />
                    )}
                    {qrJob && <p className="muted small fallback-label">Camera not working? Type the number printed on the sticker:</p>}
                    <form className="check-form" onSubmit={submitInput}>
                        <input
                            ref={inputRef}
                            type="number"
                            inputMode="numeric"
                            placeholder="Sticker #"
                            value={input}
                            onChange={(e) => setInput(e.target.value)}
                            aria-label="Sticker number"
                        />
                        <button type="submit" className={`btn ${qrJob ? 'ghost' : 'primary'}`} disabled={!input}>
                            Check
                        </button>
                    </form>
                    <p className={`feedback ${feedback?.type || ''}`} aria-live="assertive">
                        {feedback ? feedback.text : qrJob ? 'Scan each sticker as the item comes off / onto the truck.' : 'Type each sticker number as the item comes off / onto the truck.'}
                    </p>
                </div>
            )}

            <div className="card">
                <div className="card-head">
                    <h2>Stickers</h2>
                    {open && !complete && (
                        <button type="button" className="btn ghost small" onClick={checkAll}>
                            Check All
                        </button>
                    )}
                </div>
                <div className="bingo-board">
                    {active.map((i) => {
                        const on = checked.has(i.id);
                        return (
                            <button
                                key={i.id}
                                type="button"
                                className={on ? 'on' : ''}
                                title={i.name}
                                disabled={!open}
                                onClick={() => (on ? uncheck(i.stickerNo) : check(i.stickerNo, 'manual'))}
                            >
                                {i.stickerNo}
                            </button>
                        );
                    })}
                </div>
                {open && <p className="muted small">Tap a number to check it; tap a green one to undo.</p>}
            </div>

            {state.recent.length > 0 && (
                <div className="card">
                    <h2>Recent</h2>
                    <ul className="recent">
                        {state.recent.map((r) => (
                            <li key={`${r.itemId}-${r.at}`}>
                                <span className="sticker">{r.stickerNo}</span>
                                <span className="item-text">
                                    <strong>{r.name}</strong>
                                    <span className="item-meta">
                                        {r.method === 'scan' ? 'Scanned' : r.method === 'all' ? 'Check All' : 'Typed'} · {r.by} · {fmtTime(r.at)}
                                    </span>
                                </span>
                            </li>
                        ))}
                    </ul>
                </div>
            )}

            <div className="card">
                <div className="card-head">
                    <h2>Damage</h2>
                    {open && (
                        <button type="button" className="btn ghost small" onClick={() => setDamageOpen(true)}>
                            + Report damage
                        </button>
                    )}
                </div>
                {state.damages.length === 0 ? (
                    <p className="muted small">No damage reported at this stage.</p>
                ) : (
                    <ul className="damages">
                        {state.damages.map((d) => (
                            <li key={d.id}>
                                <div className="damage-top">
                                    <strong>{d.stickerNo ? `#${d.stickerNo} ${d.itemName}` : 'General'}</strong>
                                    {open && (
                                        <button type="button" className="link-btn" onClick={() => removeDamage(d)}>
                                            Delete
                                        </button>
                                    )}
                                </div>
                                <p>{d.description}</p>
                                {d.photoIds.length > 0 && (
                                    <div className="photo-row">
                                        {d.photoIds.map((pid) => (
                                            <a key={pid} className="photo-thumb" href={damagePhotoUrl(job.id, pid)} target="_blank" rel="noreferrer">
                                                <img src={damagePhotoUrl(job.id, pid)} alt="Damage" />
                                            </a>
                                        ))}
                                    </div>
                                )}
                                <span className="muted small">
                                    {d.by} · {fmtTime(d.at)}
                                </span>
                            </li>
                        ))}
                    </ul>
                )}
            </div>

            {open &&
                (showClose || complete || state.customerTurn ? (
                    kind === 'delivery' ? (
                        <DeliveryFinish state={state} onDone={setState} />
                    ) : (
                        <CloseStage state={state} onClosed={setState} />
                    )
                ) : (
                    <button type="button" className="btn ghost block" onClick={() => setShowClose(true)}>
                        {kind === 'delivery' ? "Customer's turn" : 'Close this stage'} with items not checked…
                    </button>
                ))}

            {done && kind === 'delivery' && <SendLink job={job} delivered />}

            {state.strangers?.length > 0 && (
                <div className="card stranger-card">
                    <h2>Not on the pickup inventory</h2>
                    <p className="muted small">These stickers were scanned or typed here but were not added at pickup. The office can see this list.</p>
                    <ul>
                        {state.strangers.map((x) => (
                            <li key={x.stickerNo}>
                                <strong>#{x.stickerNo}</strong>
                                <span>
                                    {x.result === 'voided' ? 'Voided at pickup' : 'Not on inventory'} · {x.by}
                                    {x.times > 1 ? ` · ${x.times}×` : ''}
                                </span>
                            </li>
                        ))}
                    </ul>
                </div>
            )}

            {stranger && (
                <div className="sheet-backdrop stranger-backdrop" role="alertdialog" aria-modal="true" aria-labelledby="stranger-title">
                    <div className="stranger-box">
                        <span className="stranger-icon" aria-hidden="true">!</span>
                        <h2 id="stranger-title">Sticker #{stranger.stickerNo} {stranger.result === 'voided' ? 'was voided' : 'is not on this job'}</h2>
                        <p>
                            {stranger.result === 'voided'
                                ? 'This item was voided at pickup, so it should not be here.'
                                : 'This sticker was not added at pickup. It may belong to another job, or it was missed on the inventory.'}{' '}
                            Set the item aside and call the office.
                        </p>
                        <button type="button" className="btn primary block" onClick={() => setStranger(null)}>
                            OK, I set it aside
                        </button>
                    </div>
                </div>
            )}

            {damageOpen && (
                <DamageSheet
                    job={job}
                    kind={kind}
                    onClose={() => setDamageOpen(false)}
                    onDone={(s) => {
                        setState(s);
                        setDamageOpen(false);
                        setFeedback({ type: 'ok', text: 'Damage report saved.' });
                    }}
                />
            )}
        </section>
    );
};

export default StagePage;
