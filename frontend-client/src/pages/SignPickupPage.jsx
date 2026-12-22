import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { fmtCf, fmtLbs, useMeta } from '../lib/jobs';
import SignaturePad from '../components/SignaturePad';
import '../styles/Jobs.css';

/**
 * Verificarea și semnarea inventarului la preluare: rezumatul, apoi semnătura șoferului (Carrier)
 * și a clientului (Customer). Ambele sunt obligatorii; după semnare inventarul nu se mai modifică.
 */
const SignPickupPage = () => {
    const { id } = useParams();
    const { user } = useAuth();
    const navigate = useNavigate();
    const { meta } = useMeta();
    const [job, setJob] = useState(null);
    const [error, setError] = useState('');
    const [carrierName, setCarrierName] = useState(user.fullName);
    const [customerName, setCustomerName] = useState('');
    const [accepted, setAccepted] = useState(false);
    const [carrierSigned, setCarrierSigned] = useState(false);
    const [customerSigned, setCustomerSigned] = useState(false);
    const [busy, setBusy] = useState(false);
    const carrierPad = useRef(null);
    const customerPad = useRef(null);

    useEffect(() => {
        api.job(id)
            .then(({ job }) => {
                if (job.inventoryLocked) return navigate(`/jobs/${id}`, { replace: true });
                setJob(job);
                setCustomerName(job.customerName);
            })
            .catch((e) => setError(e.message));
    }, [id, navigate]);

    if (error && !job) return <p className="form-error page">{error}</p>;
    if (!job || !meta) return <p className="muted page">Loading…</p>;

    const items = job.items.filter((i) => !i.voided);
    const used = meta.materials.filter((m) => job.materials[m.key] > 0);
    const ready = carrierName.trim().length >= 2 && customerName.trim().length >= 2 && accepted && carrierSigned && customerSigned;

    const submit = async () => {
        setBusy(true);
        setError('');
        try {
            await api.signPickup(job.id, {
                carrierName: carrierName.trim(),
                carrierSignature: carrierPad.current?.toDataURL(),
                customerName: customerName.trim(),
                customerSignature: customerPad.current?.toDataURL(),
                accepted: true
            });
            navigate(`/jobs/${job.id}`, { replace: true });
        } catch (e) {
            setError(e.message);
            setBusy(false);
        }
    };

    return (
        <section className="page narrow sign-page">
            <Link to={`/jobs/${job.id}`} className="back-link">
                ← Back to inventory
            </Link>
            <h1>Review &amp; sign</h1>
            <p className="muted">
                Request #{job.requestNo} · {job.customerName}
            </p>

            <div className="totals sign-totals">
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

            <div className="card">
                <div className="card-head">
                    <h2>Inventory</h2>
                    <Link to={`/jobs/${job.id}`} className="btn ghost small">
                        Edit
                    </Link>
                </div>
                <ul className="review-list">
                    {items.map((i) => (
                        <li key={i.id}>
                            <span className="sticker">{i.stickerNo}</span>
                            <span className="item-text">
                                <strong>{i.name}</strong>
                                <span className="item-meta">{[i.size, i.packedBy, i.conditions.join(' ')].filter(Boolean).join(' · ')}</span>
                            </span>
                            <span className="item-cf">{fmtCf(i.cf)} CF</span>
                        </li>
                    ))}
                </ul>
                {job.totals.voided > 0 && <p className="muted small">{job.totals.voided} voided item(s) stay on the record and are not counted.</p>}
                {used.length > 0 && (
                    <p className="review-materials">
                        <strong>Materials:</strong> {used.map((m) => `${m.label} ${job.materials[m.key]}`).join(' · ')}
                    </p>
                )}
            </div>

            <div className="card form">
                <h2>1 · Carrier (driver)</h2>
                <label className="field">
                    <span>Driver name</span>
                    <input value={carrierName} onChange={(e) => setCarrierName(e.target.value)} />
                </label>
                <SignaturePad ref={carrierPad} onChange={setCarrierSigned} height={160} />
            </div>

            <div className="card form">
                <h2>2 · Customer</h2>
                <p className="muted small">Hand the phone to the customer.</p>
                <p className="agreement">{meta.pickupAgreement}</p>
                <label className="agree">
                    <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
                    <span>I agree with this inventory ({job.totals.items} items).</span>
                </label>
                <p className="muted small">
                    See our{' '}
                    <a href="/terms" target="_blank" rel="noopener">Terms of Use</a> and{' '}
                    <a href="/privacy" target="_blank" rel="noopener">Privacy Notice</a>.
                </p>
                <label className="field">
                    <span>Customer name</span>
                    <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
                </label>
                <SignaturePad ref={customerPad} onChange={setCustomerSigned} height={160} />
            </div>

            {error && <p className="form-error" role="alert">{error}</p>}
            <button type="button" className="btn primary block sign-submit" disabled={!ready || busy} onClick={submit}>
                {busy ? 'Saving…' : 'Sign inventory'}
            </button>
            {!ready && (
                <p className="muted small center">
                    {!carrierSigned ? 'The driver signs first.' : !accepted ? 'The customer checks the agreement box.' : !customerSigned ? 'The customer signs.' : 'Enter both names.'}
                </p>
            )}
            <p className="muted small center">After signing, the pickup inventory can no longer be changed.</p>
        </section>
    );
};

export default SignPickupPage;
