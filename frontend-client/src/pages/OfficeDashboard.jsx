import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

/** Dashboard-ul biroului. Cifrele reale apar odată cu joburile. */
const OfficeDashboard = () => {
    const { user } = useAuth();
    const cards = [
        { label: 'Jobs this month', value: 0 },
        { label: 'Active jobs', value: 0 },
        { label: 'In storage', value: 0 },
        { label: 'Archived', value: 0 }
    ];
    return (
        <section className="page">
            <div className="page-head">
                <div>
                    <h1>Hi, {user.fullName.split(' ')[0]}</h1>
                    <p className="muted">RELOQ Inventory overview.</p>
                </div>
                <Link to="/office/team" className="btn ghost">
                    Manage team
                </Link>
            </div>
            <div className="stats">
                {cards.map((c) => (
                    <div key={c.label} className="stat">
                        <strong>{c.value}</strong>
                        <span>{c.label}</span>
                    </div>
                ))}
            </div>
        </section>
    );
};

export default OfficeDashboard;
