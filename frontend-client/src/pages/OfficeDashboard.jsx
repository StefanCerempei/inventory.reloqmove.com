import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import '../styles/Dashboard.css';

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** „Today”, „Tomorrow” sau „Mon, Dec 22”. */
const dayLabel = (day) => {
    const today = new Date();
    const tomorrow = new Date(today);
    tomorrow.setDate(today.getDate() + 1);
    if (day === ymd(today)) return 'Today';
    if (day === ymd(tomorrow)) return 'Tomorrow';
    const [y, m, d] = day.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
};

/** „5 min ago”, „3 h ago”, „Dec 12”. */
const ago = (iso) => {
    const s = (Date.now() - new Date(iso).getTime()) / 1000;
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)} min ago`;
    if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
    if (s < 172800) return 'yesterday';
    return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

const greeting = () => {
    const h = new Date().getHours();
    return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
};

const ICONS = {
    damage: 'M12 3 2 20h20zM12 10v4M12 17v.5',
    sticker: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2M20 14v2M14 18v2h2M18 18h2v2'
};
const Icon = ({ d }) => (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={d} />
    </svg>
);

const Empty = ({ children }) => <p className="dash-empty">{children}</p>;

const initials = (name) =>
    name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0].toUpperCase())
        .join('');

/** Adăugare rapidă: nume + email → șoferul primește invitația și își alege parola. */
const AddDriver = ({ onDone, onCancel }) => {
    const [fullName, setFullName] = useState('');
    const [email, setEmail] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const submit = async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
            const { user, invited } = await api.addMember({ role: 'driver', fullName: fullName.trim(), email: email.trim(), phone: '', password: '' });
            onDone(
                invited
                    ? `${user.fullName} was added. We emailed ${user.email} a link to choose a password and start scanning.`
                    : `${user.fullName} was added, but the invite email could not be sent. Open Team to send it again.`
            );
        } catch (err) {
            setError(err.message);
            setBusy(false);
        }
    };
    return (
        <form className="crew-form" onSubmit={submit} noValidate>
            <label className="field">
                <span>Driver name</span>
                <input value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="off" autoFocus />
            </label>
            <label className="field">
                <span>Email</span>
                <input type="email" inputMode="email" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" placeholder="driver@email.com" />
            </label>
            <div className="crew-form-actions">
                <button type="submit" className="btn primary" disabled={busy || fullName.trim().length < 2 || !/^\S+@\S+\.\S+$/.test(email.trim())}>
                    {busy ? 'Sending…' : 'Add & send invite'}
                </button>
                <button type="button" className="btn ghost" onClick={onCancel} disabled={busy}>
                    Cancel
                </button>
            </div>
            {error && <p className="form-error">{error}</p>}
        </form>
    );
};

/** Toată echipa de pe teren, sus de tot: cine e pe ce job acum / azi. */
const Crew = ({ crew, onChanged }) => {
    const [adding, setAdding] = useState(false);
    const [msg, setMsg] = useState('');
    const [error, setError] = useState('');
    const active = crew.filter((m) => m.active);
    const resend = async (m) => {
        setMsg('');
        setError('');
        try {
            await api.inviteMember(m.id);
            setMsg(`Invite sent again to ${m.email}.`);
        } catch (e) {
            setError(e.message);
        }
    };
    return (
        <div className="card dash-card crew-card">
            <div className="dash-head">
                <h2>
                    Crew <span className="crew-total">{active.length}</span>
                </h2>
                <div className="row">
                    <Link to="/office/team" className="dash-more">
                        Manage team →
                    </Link>
                    {!adding && (
                        <button type="button" className="btn primary small" onClick={() => { setAdding(true); setMsg(''); setError(''); }}>
                            + Add driver
                        </button>
                    )}
                </div>
            </div>
            {adding && (
                <AddDriver
                    onCancel={() => setAdding(false)}
                    onDone={(text) => {
                        setAdding(false);
                        setMsg(text);
                        onChanged();
                    }}
                />
            )}
            {msg && <p className="form-success">{msg}</p>}
            {error && <p className="form-error">{error}</p>}
            {active.length === 0 ? (
                !adding && <Empty>No drivers yet. Add a driver with their name and email: they get a link to log in and scan items.</Empty>
            ) : (
                <ul className="crew-grid">
                    {active.map((m) => {
                        const status = m.liveJob
                            ? { cls: 'live', text: `${m.liveJob.stage} · #${m.liveJob.requestNo}`, to: m.liveJob.kind === 'pickup' ? `/jobs/${m.liveJob.id}` : `/jobs/${m.liveJob.id}/stages/${m.liveJob.kind}` }
                            : m.todayJob
                              ? { cls: 'today', text: `Today · #${m.todayJob.requestNo} ${m.todayJob.customerName}`, to: `/jobs/${m.todayJob.id}` }
                              : { cls: '', text: m.openJobs ? `${m.openJobs} open job${m.openJobs > 1 ? 's' : ''}` : 'No jobs assigned' };
                        return (
                            <li key={m.id} className={`crew-member ${status.cls}`}>
                                <span className="crew-avatar" aria-hidden="true">
                                    {initials(m.fullName)}
                                </span>
                                <span className="crew-text">
                                    <strong>{m.fullName}</strong>
                                    {status.to ? (
                                        <Link to={status.to} className="crew-status">
                                            {status.text}
                                        </Link>
                                    ) : (
                                        <span className="crew-status">{status.text}</span>
                                    )}
                                    <small>{m.email || m.phone}</small>
                                    {!m.joined && (
                                        <span className="crew-invite">
                                            Invite pending
                                            {m.email && (
                                                <button type="button" className="link-btn" onClick={() => resend(m)}>
                                                    Resend
                                                </button>
                                            )}
                                        </span>
                                    )}
                                </span>
                            </li>
                        );
                    })}
                </ul>
            )}
        </div>
    );
};

/** Dashboard-ul biroului: ce se întâmplă azi, ce cere atenție, ce urmează. */
const OfficeDashboard = () => {
    const { user } = useAuth();
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    const [resolving, setResolving] = useState('');

    /** „Resolved”: rândul dispare imediat; revine doar dacă apare ceva nou pe același job. */
    const resolve = async (a) => {
        const key = `${a.type}-${a.job.id}`;
        setResolving(key);
        try {
            await api.resolveAttention(a.job.id, a.type);
            setData((d) => ({ ...d, attention: d.attention.filter((x) => !(x.type === a.type && x.job.id === a.job.id)) }));
            load();
        } catch (e) {
            setError(e.message);
        } finally {
            setResolving('');
        }
    };

    const load = () =>
        api.dashboard()
            .then((d) => {
                setData(d);
                setError('');
            })
            .catch((e) => setError(e.message));
    useEffect(() => {
        load();
        // Se actualizează singur cât timp pagina e deschisă (echipele lucrează pe teren).
        const t = setInterval(() => document.visibilityState === 'visible' && load(), 60000);
        return () => clearInterval(t);
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const c = data?.counts;
    const cards = [
        { label: 'Moves today', value: c?.today, to: '/jobs' },
        { label: 'Moves this month', value: c?.thisMonth, to: '/jobs' },
        { label: 'Active jobs', value: c?.active, to: '/jobs' },
        { label: 'Completed this week', value: c?.doneWeek, to: '/office/reports' }
    ];

    return (
        <section className="page dashboard">
            <div className="page-head">
                <div>
                    <h1>
                        {greeting()}, {user.fullName.split(' ')[0]}
                    </h1>
                    <p className="muted">{new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</p>
                </div>
                <div className="row">
                    <Link to="/jobs/new" className="btn primary">
                        + New job
                    </Link>
                    <Link to="/jobs" className="btn ghost">
                        All jobs
                    </Link>
                </div>
            </div>

            {data && <Crew crew={data.crew} onChanged={load} />}

            <div className="stats">
                {cards.map((k) => (
                    <Link key={k.label} to={k.to} className="stat stat-link">
                        <strong>{k.value ?? '–'}</strong>
                        <span>{k.label}</span>
                    </Link>
                ))}
            </div>

            {error && <p className="form-error">{error}</p>}
            {!data ? (
                !error && <p className="muted">Loading…</p>
            ) : (
                <div className="dash-grid">
                    <div className="dash-main">
                        <div className={`card dash-card ${data.attention.length ? 'attention' : ''}`}>
                            <div className="dash-head">
                                <h2>Needs attention</h2>
                                {data.attention.length > 0 && <span className="dash-count">{data.attention.length}</span>}
                            </div>
                            {data.attention.length === 0 ? (
                                <Empty>All clear — no damage, missing items or unknown stickers.</Empty>
                            ) : (
                                <ul className="dash-list">
                                    {data.attention.map((a) => (
                                        <li key={`${a.type}-${a.job.id}`} className="attention-item">
                                            <Link to={a.to || `/jobs/${a.job.id}`} className={`dash-row alert-${a.level}`}>
                                                <span className="dash-icon">
                                                    <Icon d={ICONS[a.type]} />
                                                </span>
                                                <span className="dash-text">
                                                    <strong>
                                                        #{a.job.requestNo} · {a.job.customerName}
                                                    </strong>
                                                    <span>{a.text}</span>
                                                </span>
                                                {a.at && <small>{ago(a.at)}</small>}
                                            </Link>
                                            <button
                                                type="button"
                                                className="btn ghost small resolve-btn"
                                                disabled={resolving === `${a.type}-${a.job.id}`}
                                                onClick={() => resolve(a)}
                                                title="Remove from Needs attention. It comes back only if something new happens on this job."
                                            >
                                                ✓ Resolved
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>

                        <div className="card dash-card">
                            <div className="dash-head">
                                <h2>Happening now</h2>
                                {data.live.length > 0 && <span className="live-dot">Live</span>}
                            </div>
                            {data.live.length === 0 ? (
                                <Empty>No crew is working on a job right now.</Empty>
                            ) : (
                                <ul className="dash-list">
                                    {data.live.map((l) => {
                                        const pickup = l.kind === 'pickup';
                                        const pct = !pickup && l.items ? Math.round((l.checked / l.items) * 100) : 0;
                                        return (
                                            <li key={`${l.id}-${l.kind}`}>
                                                <Link to={pickup ? `/jobs/${l.id}` : `/jobs/${l.id}/stages/${l.kind}`} className="dash-row">
                                                    <span className="dash-text">
                                                        <strong>
                                                            #{l.requestNo} · {l.customerName}
                                                        </strong>
                                                        <span>
                                                            {l.stage}
                                                            {l.lead ? ` · ${l.lead}` : ''}
                                                            {l.startedAt ? ` · started ${ago(l.startedAt)}` : ''}
                                                        </span>
                                                        {!pickup && (
                                                            <span className="mini-bar" aria-hidden="true">
                                                                <span style={{ width: `${pct}%` }} />
                                                            </span>
                                                        )}
                                                    </span>
                                                    <small className="dash-num">{pickup ? `${l.items} item${l.items === 1 ? '' : 's'}` : `${l.checked}/${l.items}`}</small>
                                                </Link>
                                            </li>
                                        );
                                    })}
                                </ul>
                            )}
                        </div>

                        <div className="card dash-card">
                            <div className="dash-head">
                                <h2>Next 7 days</h2>
                                <Link to="/jobs" className="dash-more">
                                    All jobs →
                                </Link>
                            </div>
                            {data.upcoming.length === 0 ? (
                                <Empty>No moves scheduled for the next 7 days.</Empty>
                            ) : (
                                <ul className="dash-list">
                                    {data.upcoming.map((u) => (
                                        <li key={u.id}>
                                            <Link to={`/jobs/${u.id}`} className="dash-row">
                                                <span className={`day-chip ${dayLabel(u.moveDate) === 'Today' ? 'today' : ''}`}>{dayLabel(u.moveDate)}</span>
                                                <span className="dash-text">
                                                    <strong>
                                                        #{u.requestNo} · {u.customerName}
                                                    </strong>
                                                    <span>{[u.from, u.to].filter(Boolean).join(' → ') || 'No address yet'}</span>
                                                    <span className="dash-meta">
                                                        {u.lead || 'No crew yet'}
                                                        {u.items ? ` · ${u.items} item${u.items === 1 ? '' : 's'}` : ''}
                                                        {u.storage ? ' · Storage in Transit' : ''}
                                                        {u.stage && u.stageStatus === 'in_progress' ? ` · ${u.stage} in progress` : ''}
                                                    </span>
                                                </span>
                                            </Link>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    </div>

                    <div className="card dash-card dash-side">
                        <div className="dash-head">
                            <h2>Recent activity</h2>
                        </div>
                        {data.activity.length === 0 ? (
                            <Empty>Nothing yet. Activity from the crews shows up here.</Empty>
                        ) : (
                            <ol className="timeline">
                                {data.activity.map((a, i) => (
                                    <li key={i} className={`t-${a.action}`}>
                                        <span className="t-dot" aria-hidden="true" />
                                        <Link to={`/jobs/${a.job.id}`}>
                                            <strong>{a.label}</strong>
                                            <span>
                                                #{a.job.requestNo} · {a.job.customerName}
                                            </span>
                                            <small>
                                                {a.by ? `${a.by} · ` : ''}
                                                {ago(a.at)}
                                            </small>
                                        </Link>
                                    </li>
                                ))}
                            </ol>
                        )}
                    </div>
                </div>
            )}
        </section>
    );
};

export default OfficeDashboard;
