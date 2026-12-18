import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import Logo from '../components/Logo';
import { api } from '../api/client';
import { useAuth, homeFor } from '../context/AuthContext';

const AuthFrame = ({ title, children }) => (
    <div className="auth-page">
        <div className="auth-card">
            <div className="auth-brand">
                <Logo variant="full" height={34} />
                <span className="auth-product">Inventory</span>
            </div>
            <h1>{title}</h1>
            {children}
            <Link to="/login" className="auth-link">
                ← Back to log in
            </Link>
        </div>
    </div>
);

export const ForgotPasswordPage = () => {
    const [email, setEmail] = useState('');
    const [sent, setSent] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const submit = async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
            await api.forgotPassword(email);
            setSent(true);
        } catch (err) {
            setError(err.message);
        } finally {
            setBusy(false);
        }
    };

    return (
        <AuthFrame title="Forgot your password?">
            {sent ? (
                <p className="form-success">If an account uses {email}, we sent it a link to choose a new password. Check your inbox.</p>
            ) : (
                <form onSubmit={submit} className="form" noValidate>
                    <p className="muted">Enter the email you log in with. If you log in with a phone number, ask the office to reset your password.</p>
                    <label className="field">
                        <span>Email</span>
                        <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
                    </label>
                    {error && <p className="form-error" role="alert">{error}</p>}
                    <button type="submit" className="btn primary block" disabled={busy || !email}>
                        {busy ? 'Sending…' : 'Send reset link'}
                    </button>
                </form>
            )}
        </AuthFrame>
    );
};

export const ResetPasswordPage = () => {
    const [params] = useSearchParams();
    const token = params.get('token') || '';
    const invite = params.get('invite') === '1';
    const { setUser } = useAuth();
    const navigate = useNavigate();
    const [password, setPassword] = useState('');
    const [done, setDone] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const submit = async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
            const res = await api.resetPassword(token, password);
            // Parola e salvată și sesiunea pornită: direct în aplicație.
            if (res.user) {
                setUser(res.user);
                navigate(homeFor(res.user), { replace: true });
                return;
            }
            setDone(true);
        } catch (err) {
            setError(err.message);
        } finally {
            setBusy(false);
        }
    };

    return (
        <AuthFrame title={invite ? 'Choose your password' : 'Choose a new password'}>
            {done ? (
                <p className="form-success">Your password was saved. You can log in now.</p>
            ) : (
                <form onSubmit={submit} className="form" noValidate>
                    {invite && <p className="muted">Welcome to RELOQ Inventory. Choose a password; next time you log in with your email and this password.</p>}
                    <label className="field">
                        <span>{invite ? 'Password' : 'New password'} (at least 8 characters)</span>
                        <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
                    </label>
                    {error && <p className="form-error" role="alert">{error}</p>}
                    <button type="submit" className="btn primary block" disabled={busy || password.length < 8 || !token}>
                        {busy ? 'Saving…' : invite ? 'Save and continue' : 'Save new password'}
                    </button>
                </form>
            )}
        </AuthFrame>
    );
};
