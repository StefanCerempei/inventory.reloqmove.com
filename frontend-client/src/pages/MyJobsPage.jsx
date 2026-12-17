import React from 'react';
import { useAuth } from '../context/AuthContext';

/** My Jobs (șofer) / lista joburilor (birou). Joburile vin în etapa următoare. */
const MyJobsPage = () => {
    const { user } = useAuth();
    return (
        <section className="page">
            <div className="page-head">
                <div>
                    <h1>{user.role === 'driver' ? 'My Jobs' : 'Jobs'}</h1>
                    <p className="muted">{user.role === 'driver' ? 'The jobs assigned to you.' : 'All inventory jobs.'}</p>
                </div>
            </div>
            <div className="empty">
                <strong>No jobs yet</strong>
                <span>Jobs you create or are assigned to will show up here.</span>
            </div>
        </section>
    );
};

export default MyJobsPage;
