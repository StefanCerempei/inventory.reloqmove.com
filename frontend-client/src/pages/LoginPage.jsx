import React, { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import Logo from '../components/Logo';
import { api } from '../api/client';
import { useAuth, homeFor } from '../context/AuthContext';

/** Formatează telefonul pe măsură ce e scris: (508) 555-0142. */
const formatPhoneInput = (value) => {
    let d = value.replace(/\D/g, '');
    if (d.length === 11 && d.startsWith('1')) d = d.slice(1);
    d = d.slice(0, 10);
    if (d.length < 4) return d;
    if (d.length < 7) return `(${d.slice(0, 3)}) ${d.slice(3)}`;
    return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
};

const LoginPage = () => {
    const { user, setUser, loading } = useAuth();
    const navigate = useNavigate();
    const [mode, setMode] = useState('driver'); // 'driver' | 'office'
    const [phone, setPhone] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    if (!loading && user) return <Navigate to={homeFor(user)} replace />;

    const submit = async (e) => {
        e.preventDefault();
        setError('');
        setBusy(true);
        try {
            // Șoferul poate intra cu telefonul sau cu emailul primit în invitație.
            const byEmail = mode === 'office' || phone.includes('@');
            const { user: u } = byEmail ? await api.login(mode === 'office' ? email : phone.trim(), password) : await api.driverLogin(phone, password);
            setUser(u);
            navigate(homeFor(u), { replace: true });
        } catch (err) {
            setError(err.message);
        } finally {
            setBusy(false);
        }
    };

    const switchMode = (m) => {
        setMode(m);
        setError('');
        setPassword('');
    };

    return (
        <div className="auth-page">
            <div className="auth-card">
                <div className="auth-brand">
                    <Logo variant="full" height={34} />
                    <span className="auth-product">Inventory</span>
                </div>
                <h1>Log in</h1>

                <div className="segmented" role="tablist" aria-label="Account type">
                    <button type="button" role="tab" aria-selected={mode === 'driver'} className={mode === 'driver' ? 'on' : ''} onClick={() => switchMode('driver')}>
                        Driver
                    </button>
                    <button type="button" role="tab" aria-selected={mode === 'office'} className={mode === 'office' ? 'on' : ''} onClick={() => switchMode('office')}>
                        Office
                    </button>
                </div>

                <form onSubmit={submit} className="form" noValidate>
                    {mode === 'driver' ? (
                        <label className="field">
                            <span>Email or phone number</span>
                            <input
                                type="text"
                                inputMode="email"
                                autoComplete="username"
                                autoCapitalize="none"
                                spellCheck={false}
                                placeholder="you@email.com or (508) 555-0142"
                                value={phone}
                                onChange={(e) => {
                                    const v = e.target.value;
                                    // Doar cifre: îl formatăm ca telefon; altfel e email.
                                    setPhone(/^[\d\s()+-]*$/.test(v) && /\d/.test(v) ? formatPhoneInput(v) : v);
                                }}
                                required
                            />
                        </label>
                    ) : (
                        <label className="field">
                            <span>Email</span>
                            <input type="email" autoComplete="username" placeholder="you@reloqmove.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
                        </label>
                    )}
                    <label className="field">
                        <span>Password</span>
                        <div className="password-wrap">
                            <input
                                type={showPassword ? 'text' : 'password'}
                                autoComplete="current-password"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                required
                            />
                            <button type="button" className="password-toggle" onClick={() => setShowPassword((s) => !s)}>
                                {showPassword ? 'Hide' : 'Show'}
                            </button>
                        </div>
                    </label>
                    {error && <p className="form-error" role="alert">{error}</p>}
                    <button type="submit" className="btn primary block" disabled={busy || !password || (mode === 'driver' ? !(phone.includes('@') || phone.replace(/\D/g, '').length >= 10) : !email)}>
                        {busy ? 'Logging in…' : 'Log in'}
                    </button>
                </form>

                <Link to="/forgot-password" className="auth-link">
                    Forgot your password?
                </Link>
                {mode === 'driver' && <p className="auth-hint">Logging in with a phone number? Ask the office to reset your password.</p>}
                <p className="auth-hint">
                    <Link to="/terms">Terms</Link> · <Link to="/privacy">Privacy</Link>
                </p>
            </div>
        </div>
    );
};

export default LoginPage;
