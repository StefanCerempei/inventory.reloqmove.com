import React, { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import Logo from './Logo';
import { useAuth } from '../context/AuthContext';

const ROLE_LABEL = { admin: 'Administrator', developer: 'Developer', dispatcher: 'Dispatcher', driver: 'Driver' };

// Iconițe simple (linie), aceeași grosime peste tot
const ICONS = {
    dashboard: 'M4 13h7V4H4v9zm9 7h7V11h-7v9zM4 20h7v-5H4v5zM13 4v5h7V4h-7z',
    jobs: 'M8 6V4h8v2m-12 0h16v13H4V6zm0 5h16',
    storage: 'M3 9l9-5 9 5v11H3V9zm5 11v-7h8v7',
    reports: 'M5 20V10m7 10V4m7 16v-7',
    team: 'M16 19v-1a4 4 0 00-8 0v1M12 11a3 3 0 100-6 3 3 0 000 6zm7 8v-1a3 3 0 00-2-2.8M17 5.2a3 3 0 010 5.6',
    catalog: 'M4 5h16M4 12h16M4 19h10',
    settings:
        'M12 15a3 3 0 100-6 3 3 0 000 6zm7.4-3a7.4 7.4 0 00-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 00-2-1.2L14.5 3h-5l-.4 2.6a7 7 0 00-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 000 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 002 1.2l.4 2.6h5l.4-2.6a7 7 0 002-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z',
    profile: 'M12 12a4 4 0 100-8 4 4 0 000 8zm-7 8a7 7 0 0114 0'
};

const Icon = ({ name }) => (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="nav-icon">
        <path d={ICONS[name]} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
);

const initials = (name) =>
    name
        .split(' ')
        .map((p) => p[0])
        .join('')
        .slice(0, 2)
        .toUpperCase();

/** Antetul comun. Pe desktop: logo + navigație + cont. Pe telefon: logo + ☰, meniul se deschide pe tot ecranul. */
const AppShell = ({ children }) => {
    const { user, logout } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();
    const [menuOpen, setMenuOpen] = useState(false);
    const office = user.role !== 'driver';
    const links = office
        ? [
              { to: '/office', label: 'Dashboard', icon: 'dashboard', end: true },
              { to: '/jobs', label: 'Jobs', icon: 'jobs' },
              { to: '/office/storage', label: 'Storage', icon: 'storage' },
              { to: '/office/reports', label: 'Reports', icon: 'reports' },
              { to: '/office/team', label: 'Team', icon: 'team' },
              { to: '/office/catalog', label: 'Catalog', icon: 'catalog' },
              ...(user.role === 'admin' || user.role === 'developer' ? [{ to: '/office/settings', label: 'Settings', icon: 'settings' }] : [])
          ]
        : [
              { to: '/jobs', label: 'My Jobs', icon: 'jobs' },
              { to: '/profile', label: 'My profile', icon: 'profile' }
          ];

    // Meniul se închide la schimbarea paginii; cât e deschis, pagina de dedesubt nu se derulează
    useEffect(() => setMenuOpen(false), [location.pathname]);
    useEffect(() => {
        if (!menuOpen) return undefined;
        const prev = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        const onKey = (e) => e.key === 'Escape' && setMenuOpen(false);
        window.addEventListener('keydown', onKey);
        return () => {
            document.body.style.overflow = prev;
            window.removeEventListener('keydown', onKey);
        };
    }, [menuOpen]);

    const doLogout = async () => {
        await logout();
        navigate('/login', { replace: true });
    };
    const tab = menuOpen ? 0 : -1;

    return (
        <div className="shell">
            <header className="shell-header">
                <div className="shell-brand">
                    <Logo height={22} />
                    <span className="shell-product">Inventory</span>
                </div>
                <nav className="shell-nav" aria-label="Main">
                    {links
                        .filter((l) => l.to !== '/profile')
                        .map((l) => (
                            <NavLink key={l.to} to={l.to} end={l.end} className={({ isActive }) => `shell-link ${isActive ? 'active' : ''}`}>
                                {l.label}
                            </NavLink>
                        ))}
                </nav>
                <div className="shell-account">
                    <NavLink to="/profile" className="shell-user" title="My profile">
                        <span className="shell-avatar" aria-hidden="true">
                            {initials(user.fullName)}
                        </span>
                        <span className="shell-user-text">
                            <strong>{user.fullName}</strong>
                            <small>{ROLE_LABEL[user.role]}</small>
                        </span>
                    </NavLink>
                    <button type="button" className="btn ghost small" onClick={doLogout}>
                        Log out
                    </button>
                </div>
                <button type="button" className="shell-burger" aria-label="Open menu" aria-expanded={menuOpen} aria-controls="shell-menu" onClick={() => setMenuOpen(true)}>
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                    </svg>
                </button>
            </header>

            {/* Meniul pe tot ecranul (doar pe telefon) */}
            <div id="shell-menu" className={`shell-menu ${menuOpen ? 'open' : ''}`} role="dialog" aria-modal="true" aria-label="Menu" aria-hidden={!menuOpen}>
                <div className="shell-menu-head">
                    <div className="shell-brand">
                        <Logo height={22} />
                        <span className="shell-product">Inventory</span>
                    </div>
                    <button type="button" className="shell-burger" aria-label="Close menu" onClick={() => setMenuOpen(false)} tabIndex={tab}>
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                        </svg>
                    </button>
                </div>
                <nav className="shell-menu-nav" aria-label="Menu">
                    {links.map((l) => (
                        <NavLink
                            key={l.to}
                            to={l.to}
                            end={l.end}
                            tabIndex={tab}
                            className={({ isActive }) => `shell-menu-item ${isActive ? 'active' : ''}`}
                            onClick={() => setMenuOpen(false)}
                        >
                            <Icon name={l.icon} />
                            {l.label}
                        </NavLink>
                    ))}
                </nav>
                <div className="shell-menu-foot">
                    <NavLink to="/profile" className="shell-menu-user" tabIndex={tab} onClick={() => setMenuOpen(false)}>
                        <span className="shell-avatar" aria-hidden="true">
                            {initials(user.fullName)}
                        </span>
                        <span>
                            <strong>{user.fullName}</strong>
                            <small>{ROLE_LABEL[user.role]}</small>
                        </span>
                    </NavLink>
                    <button type="button" className="btn ghost block" onClick={doLogout} tabIndex={tab}>
                        Log out
                    </button>
                </div>
            </div>

            <main className="shell-main">{children}</main>
        </div>
    );
};

export default AppShell;
