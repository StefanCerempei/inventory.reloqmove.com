import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth, homeFor } from './context/AuthContext';
import LoginPage from './pages/LoginPage';
import { ForgotPasswordPage, ResetPasswordPage } from './pages/PasswordPages';
import AppShell from './components/AppShell';
import JobsPage from './pages/JobsPage';
import JobFormPage from './pages/JobFormPage';
import JobPage from './pages/JobPage';
import SignPickupPage from './pages/SignPickupPage';
import StagePage from './pages/StagePage';
import StoragePage from './pages/StoragePage';
import OfficeDashboard from './pages/OfficeDashboard';
import TeamPage from './pages/TeamPage';
import ProfilePage from './pages/ProfilePage';
import CustomerPage from './pages/CustomerPage';
import ReportsPage from './pages/ReportsPage';
import SettingsPage from './pages/SettingsPage';
import LegalPage from './pages/LegalPage';
import './App.css';

/** Pagină protejată: doar pentru rolurile date; altfel la login / la pagina rolului. */
const Protected = ({ roles, children }) => {
    const { user, loading } = useAuth();
    if (loading) return <div className="page-loading">Loading…</div>;
    if (!user) return <Navigate to="/login" replace />;
    if (roles && !roles.includes(user.role)) return <Navigate to={homeFor(user)} replace />;
    return <AppShell>{children}</AppShell>;
};

const Home = () => {
    const { user, loading } = useAuth();
    if (loading) return <div className="page-loading">Loading…</div>;
    return <Navigate to={user ? homeFor(user) : '/login'} replace />;
};

const OFFICE = ['admin', 'developer', 'dispatcher'];
const ADMIN = ['admin', 'developer'];

const App = () => (
    <AuthProvider>
        <BrowserRouter>
            <Routes>
                <Route path="/" element={<Home />} />
                <Route path="/login" element={<LoginPage />} />
                <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                <Route path="/reset-password" element={<ResetPasswordPage />} />
                <Route path="/c/:token" element={<CustomerPage />} />
                <Route path="/terms" element={<LegalPage kind="terms" />} />
                <Route path="/privacy" element={<LegalPage kind="privacy" />} />

                <Route path="/jobs" element={<Protected><JobsPage /></Protected>} />
                <Route path="/jobs/new" element={<Protected><JobFormPage /></Protected>} />
                <Route path="/jobs/:id" element={<Protected><JobPage /></Protected>} />
                <Route path="/jobs/:id/edit" element={<Protected><JobFormPage /></Protected>} />
                <Route path="/jobs/:id/sign" element={<Protected><SignPickupPage /></Protected>} />
                <Route path="/jobs/:id/stages/:kind" element={<Protected><StagePage /></Protected>} />
                <Route path="/profile" element={<Protected><ProfilePage /></Protected>} />

                <Route path="/office" element={<Protected roles={OFFICE}><OfficeDashboard /></Protected>} />
                <Route path="/office/team" element={<Protected roles={OFFICE}><TeamPage /></Protected>} />
                <Route path="/office/storage" element={<Protected roles={OFFICE}><StoragePage /></Protected>} />
                <Route path="/office/reports" element={<Protected roles={OFFICE}><ReportsPage /></Protected>} />
                <Route path="/office/settings" element={<Protected roles={ADMIN}><SettingsPage /></Protected>} />

                <Route path="*" element={<Home />} />
            </Routes>
        </BrowserRouter>
    </AuthProvider>
);

export default App;
