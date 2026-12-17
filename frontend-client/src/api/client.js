// Toate cererile către API trec pe aici (cookie-ul de sesiune pleacă automat, același domeniu).
async function request(path, { method = 'GET', body } = {}) {
    let res;
    try {
        res = await fetch(`/api${path}`, {
            method,
            credentials: 'same-origin',
            headers: body ? { 'Content-Type': 'application/json' } : undefined,
            body: body ? JSON.stringify(body) : undefined
        });
    } catch {
        throw new Error('No connection. Check your internet and try again.');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        const err = new Error(data.error || 'Something went wrong. Please try again.');
        err.status = res.status;
        throw err;
    }
    return data;
}

export const api = {
    me: () => request('/auth/me'),
    login: (email, password) => request('/auth/login', { method: 'POST', body: { email, password } }),
    driverLogin: (phone, password) => request('/auth/driver-login', { method: 'POST', body: { phone, password } }),
    logout: () => request('/auth/logout', { method: 'POST' }),
    changePassword: (currentPassword, newPassword) => request('/auth/change-password', { method: 'POST', body: { currentPassword, newPassword } }),
    forgotPassword: (email) => request('/auth/forgot-password', { method: 'POST', body: { email } }),
    resetPassword: (token, password) => request('/auth/reset-password', { method: 'POST', body: { token, password } }),

    team: () => request('/team'),
    addMember: (data) => request('/team', { method: 'POST', body: data }),
    updateMember: (id, data) => request(`/team/${id}`, { method: 'PATCH', body: data }),
    setMemberPassword: (id, password) => request(`/team/${id}/password`, { method: 'POST', body: { password } }),
    setMemberActive: (id, active) => request(`/team/${id}/active`, { method: 'POST', body: { active } })
};
