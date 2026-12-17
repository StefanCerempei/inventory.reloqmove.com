import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';

/** Dashboard-ul biroului: cifrele joburilor. */
const OfficeDashboard = () => {
    const { user } = useAuth();
    const [stats, setStats] = useState(null);
    useEffect(() => {
        api.jobStats().then(setStats).catch(() => setStats({}));
    }, []);
    const cards = [
        { label: 'Moves this month', value: stats?.thisMonth },
        { label: 'Active jobs', value: stats?.active },
        { label: 'Active with storage', value: stats?.withStorage },
        { label: 'Completed', value: stats?.completed }
    ];
    return (
        <section className="page">
            <div className="page-head">
                <div>
                    <h1>Hi, {user.fullName.split(' ')[0]}</h1>
                    <p className="muted">RELOQ Inventory overview.</p>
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
            <div className="stats">
                {cards.map((c) => (
                    <div key={c.label} className="stat">
                        <strong>{c.value ?? '–'}</strong>
                        <span>{c.label}</span>
                    </div>
                ))}
            </div>
        </section>
    );
};

export default OfficeDashboard;
