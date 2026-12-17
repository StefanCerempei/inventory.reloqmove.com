import React, { useEffect, useState } from 'react';
import { api } from '../api/client';

/**
 * Trimite clientului linkul paginii lui, la cerere: pe email (cu PDF-urile atașate) sau prin SMS
 * din telefonul șoferului (se deschide aplicația Mesaje cu textul gata scris — fără costuri de SMS).
 */
const SendLink = ({ job, delivered }) => {
    const [link, setLink] = useState(null);
    const [email, setEmail] = useState(job.customerEmail || '');
    const [showEmail, setShowEmail] = useState(false);
    const [busy, setBusy] = useState(false);
    const [note, setNote] = useState(null);

    useEffect(() => {
        api.customerLink(job.id).then(setLink).catch(() => {});
    }, [job.id]);

    if (!link) return null;
    const first = job.customerName.split(' ')[0];
    const text = delivered
        ? `Hi ${first}, thank you for moving with RELOQ! Your delivery report: ${link.url}`
        : `Hi ${first}, here is your RELOQ moving inventory, signed at pickup: ${link.url}`;
    const phone = (link.phone || '').replace(/\D/g, '');
    const smsHref = `sms:${phone ? `+1${phone}` : ''}?&body=${encodeURIComponent(text)}`;

    const sendEmail = async (e) => {
        e.preventDefault();
        setBusy(true);
        setNote(null);
        try {
            await api.sendLink(job.id, 'email', email.trim());
            setNote({ ok: true, text: `Sent to ${email.trim()}.` });
            setShowEmail(false);
        } catch (err) {
            setNote({ ok: false, text: err.message });
        }
        setBusy(false);
    };

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(link.url);
            setNote({ ok: true, text: 'Link copied.' });
        } catch {
            setNote({ ok: false, text: link.url });
        }
    };

    return (
        <div className="card send-link">
            <h2>{delivered ? 'Send the delivery report' : 'Send the inventory to the customer'}</h2>
            <p className="muted small">Only if the customer asks for it. The link opens their page with the PDF{delivered ? 's and a short feedback' : ''}.</p>
            <div className="row">
                <a href={smsHref} className="btn ghost small" onClick={() => api.sendLink(job.id, 'sms').catch(() => {})}>
                    Text message
                </a>
                <button type="button" className="btn ghost small" onClick={() => setShowEmail((v) => !v)}>
                    Email
                </button>
                <button type="button" className="btn ghost small" onClick={copy}>
                    Copy link
                </button>
            </div>
            {showEmail && (
                <form className="inline-form" onSubmit={sendEmail}>
                    <input type="email" placeholder="customer@email.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Customer email" />
                    <button type="submit" className="btn primary small" disabled={busy || !email.includes('@')}>
                        {busy ? 'Sending…' : 'Send'}
                    </button>
                </form>
            )}
            {note && <p className={note.ok ? 'form-success' : 'form-error'}>{note.text}</p>}
        </div>
    );
};

export default SendLink;
