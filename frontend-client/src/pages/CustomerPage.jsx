import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, publicPdfUrl } from '../api/client';
import Logo from '../components/Logo';
import { fmtCf, fmtDay, fmtLbs } from '../lib/jobs';
import '../styles/Customer.css';

const STATUS = {
    pickup: { label: 'Pickup in progress', cls: '' },
    in_transit: { label: 'Picked up · on the way', cls: 'transit' },
    delivered: { label: 'Delivered', cls: 'delivered' }
};
const telHref = (phone) => `tel:+1${phone.replace(/\D/g, '')}`;

/** Feedback „Good / Not good”: cei mulțumiți primesc linkurile de recenzie, ceilalți scriu biroului. */
const Feedback = ({ token, initial, initialLinks }) => {
    const [rating, setRating] = useState(initial?.rating || null);
    const [links, setLinks] = useState(initialLinks || []);
    const [choice, setChoice] = useState(null);
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const send = async (r, msg = '') => {
        setBusy(true);
        setError('');
        try {
            const res = await api.publicFeedback(token, r, msg);
            setRating(res.rating);
            setLinks(res.reviewLinks || []);
        } catch (e) {
            setError(e.message);
        }
        setBusy(false);
    };

    if (rating === 'good')
        return (
            <div className="c-card c-feedback">
                <h2>Thank you!</h2>
                <p>We’re glad your move went well.{links.length ? ' Would you share it in a quick review? It helps a small local team a lot.' : ''}</p>
                {links.length > 0 && (
                    <div className="c-review-links">
                        {links.map((l) => (
                            <a key={l.name} href={l.url} target="_blank" rel="noreferrer" className="btn primary">
                                Review us on {l.name}
                            </a>
                        ))}
                    </div>
                )}
            </div>
        );
    if (rating === 'bad')
        return (
            <div className="c-card c-feedback">
                <h2>Thank you for telling us</h2>
                <p>Your message went straight to the RELOQ office. We will contact you.</p>
            </div>
        );

    return (
        <div className="c-card c-feedback">
            <h2>How did we do?</h2>
            <div className="c-rate">
                <button type="button" className={choice === 'good' ? 'on good' : 'good'} disabled={busy} onClick={() => send('good')}>
                    <span aria-hidden="true">👍</span> Good
                </button>
                <button type="button" className={choice === 'bad' ? 'on bad' : 'bad'} disabled={busy} onClick={() => setChoice('bad')}>
                    <span aria-hidden="true">👎</span> Not good
                </button>
            </div>
            {choice === 'bad' && (
                <form
                    className="c-bad"
                    onSubmit={(e) => {
                        e.preventDefault();
                        send('bad', message.trim());
                    }}
                >
                    <label htmlFor="c-msg">What went wrong? Only the RELOQ office sees this.</label>
                    <textarea id="c-msg" rows={4} maxLength={3000} value={message} onChange={(e) => setMessage(e.target.value)} />
                    <button type="submit" className="btn primary" disabled={busy || message.trim().length < 3}>
                        {busy ? 'Sending…' : 'Send to the office'}
                    </button>
                </form>
            )}
            {error && <p className="form-error">{error}</p>}
        </div>
    );
};

/** Pagina clientului (prin link, fără cont). */
const CustomerPage = () => {
    const { token } = useParams();
    const [data, setData] = useState(null);
    const [problem, setProblem] = useState(null);
    const [showItems, setShowItems] = useState(false);

    useEffect(() => {
        document.title = 'Your move · RELOQ';
        api.publicJob(token)
            .then(setData)
            .catch((e) => setProblem({ expired: e.status === 410, phone: e.data?.phone || '(508) 816-7230' }));
    }, [token]);

    const header = (phone) => (
        <header className="c-header">
            <a href="https://reloqmove.com" aria-label="RELOQ Moving Services">
                <Logo height={24} />
            </a>
            <a href={telHref(phone)} className="btn ghost small">
                Call {phone}
            </a>
        </header>
    );

    if (problem)
        return (
            <div className="c-page">
                {header(problem.phone)}
                <main className="c-main">
                    <div className="c-card c-center">
                        <h1>{problem.expired ? 'This link has expired' : 'Link not found'}</h1>
                        <p>
                            {problem.expired
                                ? 'For your security, links stay active for a limited time after delivery.'
                                : 'Please check the link in your message.'}{' '}
                            Call RELOQ at <a href={telHref(problem.phone)}>{problem.phone}</a> and we’ll send you your documents.
                        </p>
                    </div>
                </main>
            </div>
        );
    if (!data) return <div className="page-loading">Loading…</div>;

    const { job, company } = data;
    const status = STATUS[job.status];
    const delivered = job.status === 'delivered';
    const first = job.customerName.split(' ')[0];

    return (
        <div className="c-page">
            {header(company.phone)}
            <main className="c-main">
                <section className="c-hero">
                    <span className={`c-status ${status.cls}`}>{status.label}</span>
                    <h1>Hi {first},</h1>
                    <p>
                        {delivered
                            ? 'your move is complete. Here are your documents and the delivery report.'
                            : 'here is the inventory of your items. Every sticker is checked again at delivery.'}
                    </p>
                </section>

                {delivered && <Feedback token={token} initial={data.feedback} initialLinks={data.reviewLinks} />}

                <div className="c-card">
                    <h2>Documents</h2>
                    <div className="c-docs">
                        <a href={publicPdfUrl(token, 'inventory')} target="_blank" rel="noreferrer" className="c-doc">
                            <strong>Inventory</strong>
                            <span>PDF · signed at pickup</span>
                        </a>
                        {delivered && (
                            <a href={publicPdfUrl(token, 'delivery')} target="_blank" rel="noreferrer" className="c-doc">
                                <strong>Delivery report</strong>
                                <span>PDF · signed at delivery</span>
                            </a>
                        )}
                    </div>
                </div>

                {delivered && data.delivery && (
                    <div className="c-card">
                        <h2>Delivery</h2>
                        <p className="c-muted">
                            {data.delivery.verified} of {data.delivery.total} items checked at delivery
                            {data.delivery.customerName ? `, signed by ${data.delivery.customerName}` : ''}.
                        </p>
                        {data.delivery.reports.length > 0 ? (
                            <ul className="c-reports">
                                {data.delivery.reports.map((r, i) => (
                                    <li key={i} className={r.kind}>
                                        <strong>
                                            {r.kind === 'missing' ? 'Missing' : 'Damaged'}
                                            {r.stickerNo ? ` · #${r.stickerNo} ${r.itemName}` : ''}
                                        </strong>
                                        <span>{r.description}</span>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="c-ok">No damage or missing items were reported.</p>
                        )}
                        {data.delivery.reports.length > 0 && <p className="c-muted small">The RELOQ office has your report and will contact you.</p>}
                    </div>
                )}

                <div className="c-card">
                    <h2>Your move</h2>
                    <dl className="c-details">
                        <dt>Request #</dt>
                        <dd>
                            {job.requestNo}
                            {job.lotNo ? ` · LOT ${job.lotNo}` : ''}
                        </dd>
                        <dt>Move date</dt>
                        <dd>{fmtDay(job.moveDate)}</dd>
                        {job.pickupAddress && (
                            <>
                                <dt>From</dt>
                                <dd>{job.pickupAddress}</dd>
                            </>
                        )}
                        {job.deliveryAddress && (
                            <>
                                <dt>To</dt>
                                <dd>{job.deliveryAddress}</dd>
                            </>
                        )}
                        <dt>Service</dt>
                        <dd>
                            {job.serviceType} · {job.moveType}
                            {job.storageInTransit ? ' · Storage in Transit' : ''}
                        </dd>
                    </dl>
                    <ol className="c-stages">
                        {data.stages.map((s) => (
                            <li key={s.label} className={s.status}>
                                <span className="c-dot" />
                                <span>
                                    <strong>{s.label}</strong>
                                    <small>{s.status === 'done' ? (s.completedAt ? `Done · ${new Date(s.completedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : 'Done') : s.status === 'in_progress' ? 'In progress' : 'Upcoming'}</small>
                                </span>
                            </li>
                        ))}
                    </ol>
                </div>

                <div className="c-card">
                    <button type="button" className="c-items-toggle" aria-expanded={showItems} onClick={() => setShowItems((v) => !v)}>
                        <span>
                            <h2>Your items</h2>
                            <small>
                                {data.totals.items} items · {fmtCf(data.totals.cf)} CF · ~{fmtLbs(data.totals.weight)} lbs
                            </small>
                        </span>
                        <span aria-hidden="true">{showItems ? '−' : '+'}</span>
                    </button>
                    {showItems && (
                        <>
                            <ul className="c-items">
                                {data.items.map((i) => (
                                    <li key={i.stickerNo} className={i.voided ? 'voided' : ''}>
                                        <span className="c-sticker">{i.stickerNo}</span>
                                        <span>
                                            {i.name}
                                            {(i.size || i.conditions.length > 0) && <small>{[i.size, i.conditions.join(' ')].filter(Boolean).join(' · ')}</small>}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                            {data.materials.length > 0 && <p className="c-muted small">Materials: {data.materials.map((m) => `${m.label} ${m.qty}`).join(' · ')}</p>}
                        </>
                    )}
                </div>

                <footer className="c-footer">
                    <a href={company.web}>reloqmove.com</a> · <a href={telHref(company.phone)}>{company.phone}</a>
                    <br />
                    {company.name}
                    <br />
                    <a href="/terms" target="_blank" rel="noopener">Terms</a> · <a href="/privacy" target="_blank" rel="noopener">Privacy</a>
                </footer>
            </main>
        </div>
    );
};

export default CustomerPage;
