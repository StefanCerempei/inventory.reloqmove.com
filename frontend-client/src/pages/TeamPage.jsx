import React, { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';

const ROLE_LABEL = { admin: 'Administrator', developer: 'Developer', dispatcher: 'Dispatcher', driver: 'Driver' };

const formatPhoneInput = (value) => {
    let d = value.replace(/\D/g, '');
    if (d.length === 11 && d.startsWith('1')) d = d.slice(1);
    d = d.slice(0, 10);
    if (d.length < 4) return d;
    if (d.length < 7) return `(${d.slice(0, 3)}) ${d.slice(3)}`;
    return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
};

const fmtDate = (iso) =>
    iso ? new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: '2-digit', day: '2-digit', year: 'numeric' }).format(new Date(iso)) : 'Never';

/** Formularul de adăugare / editare. */
const MemberForm = ({ initial, roles, onSave, onCancel }) => {
    const editing = Boolean(initial);
    const [role, setRole] = useState(initial?.role || roles[roles.length - 1]);
    const [fullName, setFullName] = useState(initial?.fullName || '');
    const [phone, setPhone] = useState(initial?.phone || '');
    const [email, setEmail] = useState(initial?.email || '');
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const submit = async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
            await onSave(editing ? { fullName, phone, email } : { role, fullName, phone, email, password });
        } catch (err) {
            setError(err.message);
            setBusy(false);
        }
    };

    return (
        <form className="card form" onSubmit={submit} noValidate>
            <h2>{editing ? `Edit ${initial.fullName}` : 'Add a team member'}</h2>
            {!editing && roles.length > 1 && (
                <div className="segmented" role="radiogroup" aria-label="Role">
                    {roles.map((r) => (
                        <button key={r} type="button" role="radio" aria-checked={role === r} className={role === r ? 'on' : ''} onClick={() => setRole(r)}>
                            {ROLE_LABEL[r]}
                        </button>
                    ))}
                </div>
            )}
            <label className="field">
                <span>Full name</span>
                <input value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="off" />
            </label>
            <label className="field">
                <span>Phone (optional)</span>
                <input type="tel" inputMode="tel" placeholder="(508) 555-0142" value={phone} onChange={(e) => setPhone(formatPhoneInput(e.target.value))} />
            </label>
            <label className="field">
                <span>Email (used to log in)</span>
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
            </label>
            {!editing && (
                <label className="field">
                    <span>Password (optional)</span>
                    <input type="text" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" placeholder="Leave empty to email an invite" />
                    <small className="muted small">
                        {password ? 'They log in with this password (at least 8 characters).' : 'They get an email with a link to choose their own password.'}
                    </small>
                </label>
            )}
            {editing && (initial.phone !== phone || (initial.email || '') !== email) && (
                <p className="muted small">Changing the login logs this person out on all devices.</p>
            )}
            {error && <p className="form-error" role="alert">{error}</p>}
            <div className="row">
                <button type="submit" className="btn primary" disabled={busy || fullName.trim().length < 2 || (!editing && (password ? password.length < 8 : !email.includes('@')))}>
                    {busy ? 'Saving…' : editing ? 'Save changes' : password ? 'Add' : 'Add & send invite'}
                </button>
                <button type="button" className="btn ghost" onClick={onCancel} disabled={busy}>
                    Cancel
                </button>
            </div>
        </form>
    );
};

/** Resetarea parolei de către birou. */
const PasswordReset = ({ member, onDone }) => {
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const submit = async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
            await api.setMemberPassword(member.id, password);
            onDone(`New password saved for ${member.fullName}. Tell them in person or by phone.`);
        } catch (err) {
            setError(err.message);
            setBusy(false);
        }
    };
    return (
        <form className="inline-form" onSubmit={submit} noValidate>
            <input type="text" placeholder="New password (8+ characters)" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" aria-label={`New password for ${member.fullName}`} />
            <button type="submit" className="btn primary small" disabled={busy || password.length < 8}>
                Save
            </button>
            <button type="button" className="btn ghost small" onClick={() => onDone('')}>
                Cancel
            </button>
            {error && <p className="form-error">{error}</p>}
        </form>
    );
};

const TeamPage = () => {
    const { user } = useAuth();
    const [users, setUsers] = useState(null);
    const [canManage, setCanManage] = useState([]);
    const [adding, setAdding] = useState(false);
    const [editing, setEditing] = useState(null);
    const [resetting, setResetting] = useState(null);
    const [filter, setFilter] = useState('all');
    const [msg, setMsg] = useState('');
    const [error, setError] = useState('');

    const load = () =>
        api
            .team()
            .then((d) => {
                setUsers(d.users);
                setCanManage(d.canManage);
            })
            .catch((e) => setError(e.message));
    useEffect(() => {
        load();
    }, []);

    const toggleActive = async (m) => {
        if (m.active && !window.confirm(`Disable ${m.fullName}? They will be logged out right away.`)) return;
        try {
            await api.setMemberActive(m.id, !m.active);
            setMsg(m.active ? `${m.fullName} was disabled.` : `${m.fullName} can log in again.`);
            load();
        } catch (e) {
            setError(e.message);
        }
    };

    const invite = async (m) => {
        setMsg('');
        setError('');
        try {
            await api.inviteMember(m.id);
            setMsg(`We emailed ${m.email} a link to choose a password.`);
        } catch (e) {
            setError(e.message);
        }
    };

    const shown = (users || []).filter((u) => filter === 'all' || (filter === 'office' ? u.role !== 'driver' : u.role === 'driver'));

    return (
        <section className="page">
            <div className="page-head">
                <div>
                    <h1>Team</h1>
                    <p className="muted">{user.role === 'admin' || user.role === 'developer' ? 'Office accounts and drivers.' : 'Drivers and crew leads.'}</p>
                </div>
                {!adding && !editing && (
                    <button type="button" className="btn primary" onClick={() => setAdding(true)}>
                        + Add {canManage.length > 1 ? 'member' : 'driver'}
                    </button>
                )}
            </div>

            {adding && (
                <MemberForm
                    roles={canManage}
                    onCancel={() => setAdding(false)}
                    onSave={async (data) => {
                        const { user: created, invited } = await api.addMember(data);
                        setAdding(false);
                        setMsg(
                            data.password
                                ? `${created.fullName} was added. They can log in now.`
                                : invited
                                  ? `${created.fullName} was added. We emailed ${created.email} a link to choose a password.`
                                  : `${created.fullName} was added, but the invite email could not be sent. Use “Send invite” or “Reset password”.`
                        );
                        load();
                    }}
                />
            )}
            {editing && (
                <MemberForm
                    initial={editing}
                    roles={canManage}
                    onCancel={() => setEditing(null)}
                    onSave={async (data) => {
                        await api.updateMember(editing.id, data);
                        setEditing(null);
                        setMsg('Changes saved.');
                        load();
                    }}
                />
            )}

            {msg && <p className="form-success">{msg}</p>}
            {error && <p className="form-error">{error}</p>}

            <div className="segmented compact" role="tablist" aria-label="Filter">
                {[
                    ['all', 'All'],
                    ['driver', 'Drivers'],
                    ['office', 'Office']
                ].map(([k, l]) => (
                    <button key={k} type="button" role="tab" aria-selected={filter === k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>
                        {l}
                    </button>
                ))}
            </div>

            {!users ? (
                <p className="muted">Loading…</p>
            ) : (
                <ul className="member-list">
                    {shown.map((m) => {
                        const manageable = canManage.includes(m.role);
                        return (
                            <li key={m.id} className={`member ${m.active ? '' : 'disabled'}`}>
                                <div className="member-main">
                                    <div className="member-name">
                                        <strong>{m.fullName}</strong>
                                        <span className={`badge ${m.role}`}>{ROLE_LABEL[m.role]}</span>
                                        {!m.active && <span className="badge off">Disabled</span>}
                                    </div>
                                    <div className="member-meta">
                                        {m.phone && <span>{m.phone}</span>}
                                        {m.email && <span>{m.email}</span>}
                                        <span>{m.lastLoginAt ? `Last login: ${fmtDate(m.lastLoginAt)}` : 'Not logged in yet'}</span>
                                    </div>
                                    {resetting === m.id && (
                                        <PasswordReset
                                            member={m}
                                            onDone={(text) => {
                                                setResetting(null);
                                                if (text) setMsg(text);
                                            }}
                                        />
                                    )}
                                </div>
                                {manageable && resetting !== m.id && (
                                    <div className="member-actions">
                                        <button type="button" className="btn ghost small" onClick={() => { setEditing(m); setAdding(false); setMsg(''); }}>
                                            Edit
                                        </button>
                                        {m.email && m.active && (
                                            <button type="button" className="btn ghost small" onClick={() => invite(m)}>
                                                {m.lastLoginAt ? 'Email a password link' : 'Send invite again'}
                                            </button>
                                        )}
                                        <button type="button" className="btn ghost small" onClick={() => { setResetting(m.id); setMsg(''); }}>
                                            Set password
                                        </button>
                                        <button type="button" className={`btn small ${m.active ? 'danger' : 'ghost'}`} onClick={() => toggleActive(m)}>
                                            {m.active ? 'Disable' : 'Enable'}
                                        </button>
                                    </div>
                                )}
                            </li>
                        );
                    })}
                    {shown.length === 0 && <li className="empty">No one here yet.</li>}
                </ul>
            )}
        </section>
    );
};

export default TeamPage;
