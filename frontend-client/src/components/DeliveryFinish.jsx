import React, { useRef, useState } from 'react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import SignaturePad from './SignaturePad';
import { compressImage } from '../utils/photos';

const YesNo = ({ label, value, onChange }) => (
    <fieldset className="choice">
        <legend>{label}</legend>
        <div className="choice-options">
            {[
                [true, 'Yes'],
                [false, 'No']
            ].map(([v, l]) => (
                <button key={l} type="button" aria-pressed={value === v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>
                    {l}
                </button>
            ))}
        </div>
    </fieldset>
);

/** Un obiect raportat de client: lipsă sau deteriorat, cu poze opționale. */
const ReportRow = ({ report, job, onChange, onRemove }) => {
    const fileRef = useRef(null);
    const item = job.items.find((i) => String(i.stickerNo) === String(report.stickerNo).trim());
    const choose = async (e) => {
        const files = [...(e.target.files || [])].slice(0, 3 - report.photos.length);
        e.target.value = '';
        const added = [];
        for (const f of files) {
            try {
                const blob = await compressImage(f);
                added.push({ blob, url: URL.createObjectURL(blob) });
            } catch {
                // formatul nu poate fi citit: poza e ignorată
            }
        }
        onChange({ ...report, photos: [...report.photos, ...added] });
    };
    return (
        <li className={`report-row ${report.kind}`}>
            <div className="report-top">
                <strong>{report.kind === 'missing' ? 'Missing item' : 'Damaged item'}</strong>
                <button type="button" className="link-btn" onClick={onRemove}>
                    Remove
                </button>
            </div>
            <label className="field">
                <span>Sticker #</span>
                <input type="number" inputMode="numeric" value={report.stickerNo} onChange={(e) => onChange({ ...report, stickerNo: e.target.value })} />
                {item && <small className="muted">{item.name}</small>}
            </label>
            <label className="field">
                <span>{report.kind === 'missing' ? 'Notes (optional)' : 'What is damaged?'}</span>
                <textarea rows={2} maxLength={1000} value={report.description} onChange={(e) => onChange({ ...report, description: e.target.value })} />
            </label>
            {report.kind === 'damage' && (
                <div className="photo-row">
                    {report.photos.map((p, i) => (
                        <div key={p.url} className="photo-thumb">
                            <img src={p.url} alt="Damage" />
                            <button type="button" aria-label="Remove photo" onClick={() => onChange({ ...report, photos: report.photos.filter((_, j) => j !== i) })}>
                                ×
                            </button>
                        </div>
                    ))}
                    {report.photos.length < 3 && (
                        <button type="button" className="photo-add" onClick={() => fileRef.current?.click()}>
                            + Photo
                        </button>
                    )}
                    <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={choose} />
                </div>
            )}
        </li>
    );
};

let rowId = 0;
const newReport = (kind, stickerNo = '') => ({ id: ++rowId, kind, stickerNo: String(stickerNo), description: '', photos: [] });

/** Customer's Turn: clientul răspunde, trece ce lipsește sau e deteriorat, și semnează (Delivery – Customer). */
const CustomerTurn = ({ state, onDone }) => {
    const { job } = state;
    const [allDelivered, setAllDelivered] = useState(null);
    const [anyDamage, setAnyDamage] = useState(null);
    const [reports, setReports] = useState([]);
    const [name, setName] = useState(job.customerName);
    const [accepted, setAccepted] = useState(false);
    const [signed, setSigned] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const pad = useRef(null);

    const answerDelivered = (v) => {
        setAllDelivered(v);
        // Stickerele încă nebifate sunt propuse ca lipsă; clientul le poate scoate
        if (v === false && !reports.some((r) => r.kind === 'missing'))
            setReports((list) => [...list, ...(state.missing.length ? state.missing.map((n) => newReport('missing', n)) : [newReport('missing')])]);
        if (v === true) setReports((list) => list.filter((r) => r.kind !== 'missing'));
    };
    const answerDamage = (v) => {
        setAnyDamage(v);
        if (v === true && !reports.some((r) => r.kind === 'damage')) setReports((list) => [...list, newReport('damage')]);
        if (v === false) setReports((list) => list.filter((r) => r.kind !== 'damage'));
    };
    const update = (id, next) => setReports((list) => list.map((r) => (r.id === id ? next : r)));

    const ready = allDelivered !== null && anyDamage !== null && name.trim().length >= 2 && accepted && signed;

    const submit = async () => {
        for (const r of reports) {
            if (!r.stickerNo.trim() && r.description.trim().length < 3) return setError('For each reported item, enter the sticker number or describe it.');
            if (r.kind === 'damage' && r.description.trim().length < 3) return setError('Describe what is damaged.');
        }
        setBusy(true);
        setError('');
        try {
            const res = await api.customerTurn(job.id, {
                allDelivered,
                anyDamage,
                reports: reports.map((r) => ({ stickerNo: r.stickerNo.trim() ? Number(r.stickerNo) : null, kind: r.kind, description: r.description.trim() })),
                customerName: name.trim(),
                customerSignature: pad.current?.toDataURL(),
                accepted: true
            });
            let next = res.state;
            for (let i = 0; i < reports.length; i++) {
                for (const p of reports[i].photos) {
                    try {
                        next = (await api.addDamagePhoto(job.id, 'delivery', res.reportIds[i], p.blob)).state;
                    } catch {
                        // poza nu a putut fi încărcată; raportul rămâne
                    }
                }
            }
            onDone(next);
        } catch (e) {
            setError(e.message);
            setBusy(false);
        }
    };

    return (
        <div className="card form customer-turn">
            <div>
                <p className="turn-kicker">Customer’s turn</p>
                <h2>Please check your delivery</h2>
                <p className="muted small">The driver hands you the phone. Answer, then sign.</p>
            </div>
            <YesNo label="Was everything delivered?" value={allDelivered} onChange={answerDelivered} />
            <YesNo label="Was anything damaged?" value={anyDamage} onChange={answerDamage} />

            {reports.length > 0 && (
                <ul className="reports">
                    {reports.map((r) => (
                        <ReportRow key={r.id} report={r} job={job} onChange={(next) => update(r.id, next)} onRemove={() => setReports((l) => l.filter((x) => x.id !== r.id))} />
                    ))}
                </ul>
            )}
            {(allDelivered === false || anyDamage === true) && (
                <div className="row">
                    {allDelivered === false && (
                        <button type="button" className="btn ghost small" onClick={() => setReports((l) => [...l, newReport('missing')])}>
                            + Missing item
                        </button>
                    )}
                    {anyDamage === true && (
                        <button type="button" className="btn ghost small" onClick={() => setReports((l) => [...l, newReport('damage')])}>
                            + Damaged item
                        </button>
                    )}
                </div>
            )}

            <p className="agreement">{state.deliveryAgreement}</p>
            <label className="agree">
                <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
                <span>I confirm the statement above.</span>
            </label>
            <p className="muted small">
                See our{' '}
                <a href="/terms" target="_blank" rel="noopener">Terms of Use</a> and{' '}
                <a href="/privacy" target="_blank" rel="noopener">Privacy Notice</a>.
            </p>
            <label className="field">
                <span>Your name</span>
                <input value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <SignaturePad ref={pad} onChange={setSigned} height={160} />
            {error && <p className="form-error">{error}</p>}
            <button type="button" className="btn primary block sign-submit" disabled={!ready || busy} onClick={submit}>
                {busy ? 'Saving…' : 'Sign'}
            </button>
        </div>
    );
};

/** Șoferul preia telefonul: note proprii, semnătura (Delivery – Carrier), jobul se închide. */
const DriverFinish = ({ state, onDone }) => {
    const { user } = useAuth();
    const { job } = state;
    const ct = state.customerTurn;
    const [name, setName] = useState(user.fullName);
    const [notes, setNotes] = useState('');
    const [acceptMissing, setAcceptMissing] = useState(false);
    const [signed, setSigned] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const pad = useRef(null);
    const missing = state.missing.length;
    const customerReports = state.damages.filter((d) => d.source === 'customer');
    const ready = name.trim().length >= 2 && signed && (!missing || acceptMissing);

    const submit = async () => {
        setBusy(true);
        setError('');
        try {
            const res = await api.completeStage(job.id, 'delivery', {
                carrierName: name.trim(),
                carrierSignature: pad.current?.toDataURL(),
                driverNotes: notes.trim(),
                acceptMissing
            });
            onDone(res.state);
        } catch (e) {
            setError(e.message);
            setBusy(false);
        }
    };

    return (
        <div className="card form">
            <div>
                <p className="turn-kicker driver">Driver</p>
                <h2>Finish the job</h2>
            </div>
            <div className="turn-summary">
                <span>
                    Signed by <strong>{ct.customerName}</strong>
                </span>
                <span>Everything delivered: {ct.allDelivered ? 'Yes' : 'No'}</span>
                <span>Damage: {ct.anyDamage ? 'Yes' : 'No'}</span>
                {customerReports.length > 0 && <span>{customerReports.length} item(s) reported by the customer.</span>}
            </div>
            <label className="field">
                <span>Your notes (optional)</span>
                <textarea rows={3} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything the office should know" />
            </label>
            <p className="muted small">To report damage with photos yourself, use “Report damage” above.</p>
            {missing > 0 && (
                <label className="agree warn">
                    <input type="checkbox" checked={acceptMissing} onChange={(e) => setAcceptMissing(e.target.checked)} />
                    <span>
                        Finish with <strong>{missing}</strong> sticker{missing > 1 ? 's' : ''} not verified ({state.missing.map((n) => `#${n}`).join(', ')}).
                    </span>
                </label>
            )}
            <label className="field">
                <span>Delivery – Carrier (driver)</span>
                <input value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <SignaturePad ref={pad} onChange={setSigned} height={150} />
            {error && <p className="form-error">{error}</p>}
            <button type="button" className="btn primary block sign-submit" disabled={!ready || busy} onClick={submit}>
                {busy ? 'Saving…' : 'Sign & complete job'}
            </button>
        </div>
    );
};

/** Final Delivery: întâi Customer's Turn, apoi șoferul închide jobul. */
const DeliveryFinish = ({ state, onDone }) =>
    state.customerTurn ? <DriverFinish state={state} onDone={onDone} /> : <CustomerTurn state={state} onDone={onDone} />;

export default DeliveryFinish;
