import React, { useState } from 'react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';

const ROLE_LABEL = { admin: 'Administrator', developer: 'Developer', dispatcher: 'Dispatcher', driver: 'Driver' };

const ProfilePage = () => {
    const { user } = useAuth();
    const [current, setCurrent] = useState('');
    const [next, setNext] = useState('');
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState('');
    const [error, setError] = useState('');

    const submit = async (e) => {
        e.preventDefault();
        setBusy(true);
        setMsg('');
        setError('');
        try {
            await api.changePassword(current, next);
            setMsg('Password changed. Other devices were logged out.');
            setCurrent('');
            setNext('');
        } catch (err) {
            setError(err.message);
        } finally {
            setBusy(false);
        }
    };

    return (
        <section className="page narrow">
            <div className="page-head">
                <div>
                    <h1>My profile</h1>
                    <p className="muted">{ROLE_LABEL[user.role]}</p>
                </div>
            </div>
            <div className="card">
                <dl className="details">
                    <dt>Name</dt>
                    <dd>{user.fullName}</dd>
                    {user.phone && (
                        <>
                            <dt>Phone</dt>
                            <dd>{user.phone}</dd>
                        </>
                    )}
                    {user.email && (
                        <>
                            <dt>Email</dt>
                            <dd>{user.email}</dd>
                        </>
                    )}
                </dl>
                <p className="muted small">To change your name or login, ask the office.</p>
            </div>
            <form className="card form" onSubmit={submit} noValidate>
                <h2>Change password</h2>
                <label className="field">
                    <span>Current password</span>
                    <input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
                </label>
                <label className="field">
                    <span>New password (at least 8 characters)</span>
                    <input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
                </label>
                {error && <p className="form-error" role="alert">{error}</p>}
                {msg && <p className="form-success">{msg}</p>}
                <button type="submit" className="btn primary" disabled={busy || !current || next.length < 8}>
                    {busy ? 'Saving…' : 'Change password'}
                </button>
            </form>
        </section>
    );
};

export default ProfilePage;
