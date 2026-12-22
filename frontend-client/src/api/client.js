// Toate cererile către API trec pe aici (cookie-ul de sesiune pleacă automat, același domeniu).
async function request(path, { method = 'GET', body, signal } = {}) {
    let res;
    try {
        res = await fetch(`/api${path}`, {
            method,
            credentials: 'same-origin',
            headers: body ? { 'Content-Type': 'application/json' } : undefined,
            body: body ? JSON.stringify(body) : undefined,
            signal
        });
    } catch (e) {
        if (e?.name === 'AbortError') throw e;
        throw new Error('No connection. Check your internet and try again.');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        const err = new Error(data.error || 'Something went wrong. Please try again.');
        err.status = res.status;
        err.data = data;
        throw err;
    }
    return data;
}

/** Încărcarea unei poze: octeții imaginii direct în corpul cererii. */
async function uploadImage(path, blob) {
    let res;
    try {
        res = await fetch(`/api${path}`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': blob.type || 'image/jpeg' }, body: blob });
    } catch {
        throw new Error('No connection. Check your internet and try again.');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || (res.status === 413 ? 'This photo is too large.' : 'The photo could not be uploaded.'));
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
    setMemberActive: (id, active) => request(`/team/${id}/active`, { method: 'POST', body: { active } }),
    inviteMember: (id) => request(`/team/${id}/invite`, { method: 'POST' }),

    jobMeta: () => request('/jobs/meta'),
    jobStats: () => request('/jobs/stats'),
    dashboard: () => request('/dashboard'),
    resolveAttention: (jobId, type) => request('/dashboard/attention/resolve', { method: 'POST', body: { jobId, type } }),
    jobDrivers: () => request('/jobs/drivers'),
    jobs: (params = {}) => request(`/jobs?${new URLSearchParams(params)}`),
    job: (id) => request(`/jobs/${id}`),
    jobHistory: (id) => request(`/jobs/${id}/history`),
    geocode: (q, signal) => request(`/jobs/geocode?q=${encodeURIComponent(q)}`, { signal }),
    createJob: (data) => request('/jobs', { method: 'POST', body: data }),
    updateJob: (id, data) => request(`/jobs/${id}`, { method: 'PUT', body: data }),
    setJobStatus: (id, status) => request(`/jobs/${id}/status`, { method: 'POST', body: { status } }),
    addItem: (id, data) => request(`/jobs/${id}/items`, { method: 'POST', body: data }),
    updateItem: (id, itemId, data) => request(`/jobs/${id}/items/${itemId}`, { method: 'PUT', body: data }),
    voidItem: (id, itemId, voided) => request(`/jobs/${id}/items/${itemId}/void`, { method: 'POST', body: { voided } }),
    saveMaterials: (id, materials) => request(`/jobs/${id}/materials`, { method: 'PUT', body: { materials } }),
    addPhoto: (id, itemId, blob) => uploadImage(`/jobs/${id}/items/${itemId}/photos`, blob),
    deletePhoto: (id, photoId) => request(`/jobs/${id}/photos/${photoId}`, { method: 'DELETE' }),
    signPickup: (id, data) => request(`/jobs/${id}/sign-pickup`, { method: 'POST', body: data }),

    stage: (id, kind) => request(`/jobs/${id}/stages/${kind}`),
    saveWarehouse: (id, body) => request(`/jobs/${id}/warehouse`, { method: 'PUT', body }),
    stageCheck: (id, kind, stickerNo, method) => request(`/jobs/${id}/stages/${kind}/check`, { method: 'POST', body: { stickerNo, method } }),
    stageUncheck: (id, kind, stickerNo) => request(`/jobs/${id}/stages/${kind}/uncheck`, { method: 'POST', body: { stickerNo } }),
    stageCheckAll: (id, kind) => request(`/jobs/${id}/stages/${kind}/check-all`, { method: 'POST', body: { confirm: true } }),
    addDamage: (id, kind, data) => request(`/jobs/${id}/stages/${kind}/damages`, { method: 'POST', body: data }),
    deleteDamage: (id, kind, damageId) => request(`/jobs/${id}/stages/${kind}/damages/${damageId}`, { method: 'DELETE' }),
    addDamagePhoto: (id, kind, damageId, blob) => uploadImage(`/jobs/${id}/stages/${kind}/damages/${damageId}/photos`, blob),
    completeStage: (id, kind, data) => request(`/jobs/${id}/stages/${kind}/complete`, { method: 'POST', body: data }),
    storage: () => request('/jobs/storage/list'),
    customerTurn: (id, data) => request(`/jobs/${id}/stages/delivery/customer-turn`, { method: 'POST', body: data }),
    customerLink: (id) => request(`/jobs/${id}/customer-link`),
    sendLink: (id, channel, email) => request(`/jobs/${id}/send-link`, { method: 'POST', body: { channel, email } }),

    settings: () => request('/settings'),
    saveSettings: (data) => request('/settings', { method: 'PUT', body: data }),
    reportSummary: (year) => request(`/reports/summary?year=${year}`),

    publicJob: (token) => request(`/public/${token}`),
    publicFeedback: (token, rating, message) => request(`/public/${token}/feedback`, { method: 'POST', body: { rating, message } })
};

export const jobsCsvUrl = (from, to) => `/api/reports/jobs.csv?from=${from}&to=${to}`;
export const publicPdfUrl = (token, kind) => `/api/public/${token}/${kind}.pdf`;

export const damagePhotoUrl = (jobId, photoId) => `/api/jobs/${jobId}/damage-photos/${photoId}`;
export const bingoPdfUrl = (jobId, kind) => `/api/jobs/${jobId}/stages/${kind}/bingo.pdf`;

export const photoUrl = (jobId, photoId) => `/api/jobs/${jobId}/photos/${photoId}`;
export const signatureUrl = (jobId, kind) => `/api/jobs/${jobId}/signatures/${kind}`;
export const pdfUrl = (jobId, download) => `/api/jobs/${jobId}/inventory.pdf${download ? '?download=1' : ''}`;
