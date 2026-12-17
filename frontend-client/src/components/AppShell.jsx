import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import Logo from './Logo';
import { useAuth } from '../context/AuthContext';

const ROLE_LABEL = { admin: 'Administrator', dispatcher: 'Dispatcher', driver: 'Driver' };

/** Antetul comun: logo, navigația rolului, contul. */
const AppShell = ({ children }) => {
    const { user, logout } = useAuth();
    const navigate = useNavigate();
    const office = user.role !== 'driver';
    const links = office
        ? [
              { to: '/office', label: 'Dashboard', end: true },
              { to: '/jobs', label: 'Jobs' },
              { to: '/office/storage', label: 'Storage' },
              { to: '/office/team', label: 'Team' }
          ]
        : [{ to: '/jobs', label: 'My Jobs' }];

    return (
        <div className="shell">
            <header className="shell-header">
                <div className="shell-brand">
                    <Logo height={22} />
                    <span className="shell-product">Inventory</span>
                </div>
                <nav className="shell-nav" aria-label="Main">
                    {links.map((l) => (
                        <NavLink key={l.to} to={l.to} end={l.end} className={({ isActive }) => `shell-link ${isActive ? 'active' : ''}`}>
                            {l.label}
                        </NavLink>
                    ))}
                </nav>
                <div className="shell-account">
                    <NavLink to="/profile" className="shell-user" title="My profile">
                        <span className="shell-avatar" aria-hidden="true">
                            {user.fullName
                                .split(' ')
                                .map((p) => p[0])
                                .join('')
                                .slice(0, 2)
                                .toUpperCase()}
                        </span>
                        <span className="shell-user-text">
                            <strong>{user.fullName}</strong>
                            <small>{ROLE_LABEL[user.role]}</small>
                        </span>
                    </NavLink>
                    <button
                        type="button"
                        className="btn ghost small"
                        onClick={async () => {
                            await logout();
                            navigate('/login', { replace: true });
                        }}
                    >
                        Log out
                    </button>
                </div>
            </header>
            <main className="shell-main">{children}</main>
        </div>
    );
};

export default AppShell;
