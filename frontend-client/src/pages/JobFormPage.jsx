import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { formatPhoneInput, useMeta } from '../lib/jobs';
import '../styles/Jobs.css';

const EMPTY = {
    requestNo: '',
    lotNo: '',
    customerName: '',
    customerPhone: '',
    customerPhone2: '',
    customerEmail: '',
    pickupAddress: '',
    deliveryAddress: '',
    moveDate: '',
    serviceType: '',
    moveType: '',
    storageInTransit: null,
    vehicleType: '',
    warehouseName: '',
    warehouseAddress: '',
    warehouseUnit: '',
    stickerColor: '',
    stickerStart: '1',
    stickerType: 'qr',
    officeNotes: ''
};

const STICKER_COLORS = ['Red', 'Blue', 'Green', 'Yellow', 'Orange', 'White'];

/** O selecție obligatorie, cu butoane mari (ușor de apăsat pe telefon). */
const Choice = ({ label, options, value, onChange, hint }) => (
    <fieldset className="choice">
        <legend>{label}</legend>
        <div className="choice-options">
            {options.map((o) => (
                <button key={String(o.key)} type="button" aria-pressed={value === o.key} className={value === o.key ? 'on' : ''} onClick={() => onChange(o.key)}>
                    {o.label}
                </button>
            ))}
        </div>
        {hint && <p className="muted small">{hint}</p>}
    </fieldset>
);

/** Creare / editare job. Biroul alege și echipa (Team Lead + alți șoferi). */
const JobFormPage = () => {
    const { id } = useParams();
    const editing = Boolean(id);
    const { user } = useAuth();
    const office = user.role !== 'driver';
    const navigate = useNavigate();
    const { meta } = useMeta();
    const [form, setForm] = useState(EMPTY);
    const [team, setTeam] = useState([]);
    const [drivers, setDrivers] = useState([]);
    const [stagesStarted, setStagesStarted] = useState(false);
    // „I'll insert when in warehouse”: detaliile depozitului se completează la Warehouse Unloading
    const [warehouseLater, setWarehouseLater] = useState(false);
    const [loading, setLoading] = useState(editing);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        if (office) api.jobDrivers().then((d) => setDrivers(d.drivers)).catch(() => {});
        if (!editing) return;
        api.job(id)
            .then(({ job }) => {
                setForm({
                    ...EMPTY,
                    ...Object.fromEntries(Object.keys(EMPTY).map((k) => [k, job[k] ?? EMPTY[k]])),
                    stickerStart: String(job.stickerStart)
                });
                setTeam(job.team.map((t) => ({ id: t.id, lead: t.lead })));
                setStagesStarted(job.stages.some((s) => s.status !== 'pending'));
                setWarehouseLater(job.storageInTransit && !job.warehouseName && !job.warehouseAddress && !job.warehouseUnit);
            })
            .catch((e) => setError(e.message))
            .finally(() => setLoading(false));
    }, [id, editing, office]);

    const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e && e.target ? e.target.value : e }));

    const toggleDriver = (driverId) =>
        setTeam((t) => {
            if (t.some((x) => x.id === driverId)) {
                const rest = t.filter((x) => x.id !== driverId);
                if (rest.length && !rest.some((x) => x.lead)) rest[0] = { ...rest[0], lead: true };
                return rest;
            }
            return [...t, { id: driverId, lead: t.length === 0 }];
        });
    const makeLead = (driverId) => setTeam((t) => t.map((x) => ({ ...x, lead: x.id === driverId })));

    const missing = [];
    if (!form.requestNo.trim()) missing.push('Request #');
    if (form.customerName.trim().length < 2) missing.push('customer name');
    if (!form.serviceType) missing.push('Service Type');
    if (!form.moveType) missing.push('Move Type');
    if (form.storageInTransit === null) missing.push('Storage in Transit');

    const submit = async (e) => {
        e.preventDefault();
        if (missing.length) return setError(`Please fill in: ${missing.join(', ')}.`);
        setBusy(true);
        setError('');
        const wh = warehouseLater ? { warehouseName: '', warehouseAddress: '', warehouseUnit: '' } : {};
        const body = { ...form, ...wh, stickerStart: Number(form.stickerStart) || 1, ...(office ? { team } : {}) };
        try {
            const { job } = editing ? await api.updateJob(id, body) : await api.createJob(body);
            navigate(`/jobs/${job.id}`, { replace: editing });
        } catch (err) {
            setError(err.message);
            setBusy(false);
        }
    };

    if (loading || !meta) return <p className="muted page">Loading…</p>;

    return (
        <section className="page narrow">
            <Link to={editing ? `/jobs/${id}` : '/jobs'} className="back-link">
                ← {editing ? 'Back to job' : 'Jobs'}
            </Link>
            <h1>{editing ? 'Edit job' : 'New job'}</h1>

            <form className="form job-form" onSubmit={submit} noValidate>
                <div className="card form">
                    <h2>Job numbers</h2>
                    <Choice
                        label="Stickers"
                        options={[
                            { key: 'qr', label: 'QR stickers' },
                            { key: 'plain', label: 'Number only' }
                        ]}
                        value={form.stickerType}
                        onChange={set('stickerType')}
                        hint={
                            form.stickerType === 'qr'
                                ? 'Scan each sticker to add items and at every check. The number can still be typed if the camera fails.'
                                : 'Type the sticker number when adding items and at every check.'
                        }
                    />
                    <div className="grid-2">
                        <label className="field">
                            <span>Request #</span>
                            <input value={form.requestNo} onChange={set('requestNo')} autoComplete="off" />
                        </label>
                        <label className="field">
                            <span>LOT # (sticker series)</span>
                            <input value={form.lotNo} onChange={set('lotNo')} autoComplete="off" />
                        </label>
                        <label className="field">
                            <span>Sticker color</span>
                            <input list="sticker-colors" value={form.stickerColor} onChange={set('stickerColor')} autoComplete="off" />
                            <datalist id="sticker-colors">
                                {STICKER_COLORS.map((c) => (
                                    <option key={c} value={c} />
                                ))}
                            </datalist>
                        </label>
{form.stickerType !== 'qr' && (
                        <label className="field">
                            <span>First sticker #</span>
                            <input type="number" inputMode="numeric" min="1" value={form.stickerStart} onChange={set('stickerStart')} />
                        </label>
                        )}
                    </div>
                </div>

                <div className="card form">
                    <h2>Customer</h2>
                    <label className="field">
                        <span>Full name</span>
                        <input value={form.customerName} onChange={set('customerName')} autoComplete="off" />
                    </label>
                    <div className="grid-2">
                        <label className="field">
                            <span>Phone</span>
                            <input type="tel" inputMode="tel" placeholder="(617) 555-0100" value={form.customerPhone} onChange={(e) => set('customerPhone')(formatPhoneInput(e.target.value))} />
                        </label>
                        <label className="field">
                            <span>Second phone (optional)</span>
                            <input type="tel" inputMode="tel" value={form.customerPhone2} onChange={(e) => set('customerPhone2')(formatPhoneInput(e.target.value))} />
                        </label>
                    </div>
                    <label className="field">
                        <span>Email (optional)</span>
                        <input type="email" value={form.customerEmail} onChange={set('customerEmail')} autoComplete="off" />
                    </label>
                </div>

                <div className="card form">
                    <h2>Move</h2>
                    <label className="field">
                        <span>Pickup address</span>
                        <input value={form.pickupAddress} onChange={set('pickupAddress')} autoComplete="off" />
                    </label>
                    <label className="field">
                        <span>Delivery address</span>
                        <input value={form.deliveryAddress} onChange={set('deliveryAddress')} autoComplete="off" />
                    </label>
                    <label className="field">
                        <span>Move date</span>
                        <input type="date" value={form.moveDate} onChange={set('moveDate')} />
                    </label>
                    <Choice label="Service Type" options={meta.serviceTypes} value={form.serviceType} onChange={set('serviceType')} />
                    <Choice label="Move Type" options={meta.moveTypes} value={form.moveType} onChange={set('moveType')} />
                    <Choice
                        label="Vehicle type"
                        options={meta.vehicleTypes || []}
                        value={form.vehicleType}
                        onChange={(v) => setForm((f) => ({ ...f, vehicleType: f.vehicleType === v ? '' : v }))}
                        hint={form.vehicleType ? 'Tap again to clear.' : 'Optional. The truck or van used for this move.'}
                    />
                    {stagesStarted ? (
                        <p className="muted small">Storage in Transit: {form.storageInTransit ? 'Yes' : 'No'} (locked, a verification stage has started).</p>
                    ) : (
                        <Choice
                            label="Storage in Transit"
                            options={[
                                { key: true, label: 'Yes' },
                                { key: false, label: 'No' }
                            ]}
                            value={form.storageInTransit}
                            onChange={set('storageInTransit')}
                            hint={
                                form.storageInTransit === null
                                    ? null
                                    : form.storageInTransit
                                      ? '4 verification stages: Pickup / Loading, Warehouse Unloading, Warehouse Loading, Final Delivery.'
                                      : '2 verification stages: Pickup / Loading and Final Delivery.'
                            }
                        />
                    )}
                    {form.storageInTransit && (
                        <div className="warehouse-fields">
                            <h3>Warehouse details</h3>
                            <button
                                type="button"
                                className={`btn block later-btn ${warehouseLater ? 'on' : 'ghost'}`}
                                aria-pressed={warehouseLater}
                                onClick={() => setWarehouseLater((v) => !v)}
                            >
                                {warehouseLater ? '✓ ' : ''}I’ll insert when in warehouse
                            </button>
                            {warehouseLater ? (
                                <p className="muted small">The crew fills in Storage, Address and Unit # at Warehouse Unloading.</p>
                            ) : (
                            <>
                            <div className="grid-2">
                                <label className="field">
                                    <span>Storage</span>
                                    <input value={form.warehouseName} onChange={set('warehouseName')} placeholder="e.g. RELOQ Warehouse" autoComplete="off" />
                                </label>
                                <label className="field">
                                    <span>Unit #</span>
                                    <input value={form.warehouseUnit} onChange={set('warehouseUnit')} placeholder="e.g. 214" autoComplete="off" />
                                </label>
                            </div>
                            <label className="field">
                                <span>Address</span>
                                <input value={form.warehouseAddress} onChange={set('warehouseAddress')} autoComplete="off" />
                            </label>
                            </>
                            )}
                        </div>
                    )}
                </div>

                {office && (
                    <div className="card form">
                        <h2>Crew</h2>
                        {drivers.length === 0 ? (
                            <p className="muted small">
                                No drivers yet. <Link to="/office/team" className="btn ghost small">Add drivers in Team</Link>
                            </p>
                        ) : (
                            <ul className="crew-pick">
                                {drivers.map((d) => {
                                    const picked = team.find((t) => t.id === d.id);
                                    return (
                                        <li key={d.id} className={picked ? 'on' : ''}>
                                            <label>
                                                <input type="checkbox" checked={Boolean(picked)} onChange={() => toggleDriver(d.id)} />
                                                <span>
                                                    <strong>{d.fullName}</strong>
                                                    <small>{d.phone}</small>
                                                </span>
                                            </label>
                                            {picked &&
                                                (picked.lead ? (
                                                    <span className="badge driver">Team Lead</span>
                                                ) : (
                                                    <button type="button" className="btn ghost small" onClick={() => makeLead(d.id)}>
                                                        Make lead
                                                    </button>
                                                ))}
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                        <label className="field">
                            <span>Notes for the crew (optional)</span>
                            <textarea rows={3} value={form.officeNotes} onChange={set('officeNotes')} />
                        </label>
                    </div>
                )}

                {error && <p className="form-error" role="alert">{error}</p>}
                <div className="row">
                    <button type="submit" className="btn primary" disabled={busy}>
                        {busy ? 'Saving…' : editing ? 'Save changes' : 'Create job'}
                    </button>
                    <Link to={editing ? `/jobs/${id}` : '/jobs'} className="btn ghost">
                        Cancel
                    </Link>
                </div>
            </form>
        </section>
    );
};

export default JobFormPage;
