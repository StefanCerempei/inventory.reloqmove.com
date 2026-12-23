import React, { useEffect, useState } from 'react';
import { api } from '../api/client';
import '../styles/Jobs.css';
import '../styles/Office.css';

/** Setări (doar admin): linkuri de recenzie, emailuri de alertă, termene, textele acordurilor. */
const SettingsPage = () => {
    const [form, setForm] = useState(null);
    const [error, setError] = useState('');
    const [saved, setSaved] = useState(false);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        api.settings().then((r) => setForm(r.settings)).catch((e) => setError(e.message));
    }, []);

    const set = (k) => (e) => {
        setSaved(false);
        setForm((f) => ({ ...f, [k]: e.target.value }));
    };

    const submit = async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
            const r = await api.saveSettings(form);
            setForm(r.settings);
            setSaved(true);
        } catch (err) {
            setError(err.message);
        }
        setBusy(false);
    };

    if (!form) return <section className="page">{error ? <p className="form-error">{error}</p> : <p className="muted">Loading…</p>}</section>;

    return (
        <section className="page settings-page">
            <div className="page-head">
                <div>
                    <h1>Settings</h1>
                    <p className="muted">Applies to new jobs and links. Signed documents keep the text they were signed with.</p>
                </div>
            </div>
            <form onSubmit={submit}>
                <div className="card">
                    <h2>Customer reviews</h2>
                    <p className="muted">Customers who tap “Good” on their page are invited to leave a review here.</p>
                    <div className="settings-grid">
                        <label className="field">
                            <span>Google review link</span>
                            <input type="url" placeholder="https://g.page/r/…/review" value={form.googleReviewUrl} onChange={set('googleReviewUrl')} />
                        </label>
                        <label className="field">
                            <span>Yelp review link</span>
                            <input type="url" placeholder="https://www.yelp.com/writeareview/biz/…" value={form.yelpReviewUrl} onChange={set('yelpReviewUrl')} />
                        </label>
                    </div>
                </div>

                <div className="card">
                    <h2>Customer updates</h2>
                    <p className="muted">
                        When the job has the customer's email, they get an email at each step: items loaded (with the signed inventory), in storage, out of
                        storage, and delivered (with the delivery report).
                    </p>
                    <label className="check-line">
                        <input
                            type="checkbox"
                            checked={form.customerEmails !== '0'}
                            onChange={(e) => {
                                setSaved(false);
                                setForm((f) => ({ ...f, customerEmails: e.target.checked ? '1' : '0' }));
                            }}
                        />
                        <span>Email the customer at each step</span>
                    </label>
                </div>

                <div className="card">
                    <h2>Office alerts</h2>
                    <p className="muted">Emails for completed jobs and negative feedback. Empty = all active admins.</p>
                    <div className="settings-grid">
                        <label className="field wide">
                            <span>Alert emails (comma separated)</span>
                            <input type="text" inputMode="email" placeholder="office@reloqmove.com, dan@reloqmove.com" value={form.alertEmails} onChange={set('alertEmails')} />
                        </label>
                        <label className="field">
                            <span>Customer link active after delivery (days)</span>
                            <input type="number" min="1" max="3650" value={form.linkDays} onChange={set('linkDays')} required />
                        </label>
                    </div>
                </div>

                <div className="card">
                    <h2>Agreements</h2>
                    <p className="muted">The text the customer agrees to before signing.</p>
                    <label className="field">
                        <span>Pickup (inventory)</span>
                        <textarea rows={6} value={form.pickupAgreement} onChange={set('pickupAgreement')} maxLength={3000} required />
                    </label>
                    <label className="field" style={{ marginTop: 14 }}>
                        <span>Delivery</span>
                        <textarea rows={6} value={form.deliveryAgreement} onChange={set('deliveryAgreement')} maxLength={3000} required />
                    </label>
                </div>

                <div className="card">
                    <h2>Data &amp; backup</h2>
                    <p className="muted">
                        Finished and archived jobs older than this are deleted for good, with their photos and signatures. Active jobs are never deleted.
                    </p>
                    <div className="settings-grid">
                        <label className="field">
                            <span>Keep finished jobs (years, 0 = forever)</span>
                            <input type="number" min="0" max="20" value={form.retentionYears} onChange={set('retentionYears')} required />
                        </label>
                        <div className="field">
                            <span>Backup</span>
                            <a className="btn ghost" href="/api/backup" download>
                                Download backup (.sql)
                            </a>
                            <small className="muted">The whole database, photos and signatures included. Import it in phpMyAdmin to restore.</small>
                        </div>
                    </div>
                </div>

                <div className="settings-save">
                    {error && <p className="form-error">{error}</p>}
                    {saved && <p className="form-success">Settings saved.</p>}
                    <button type="submit" className="btn primary" disabled={busy}>
                        {busy ? 'Saving…' : 'Save settings'}
                    </button>
                </div>
            </form>
        </section>
    );
};

export default SettingsPage;
