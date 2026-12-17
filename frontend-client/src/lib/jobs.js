import { useEffect, useState } from 'react';
import { api } from '../api/client';

// Listele fixe (selecții, coduri de stare, materiale, catalog) vin o singură dată de la server.
let metaCache = null;
let metaPromise = null;

export function useMeta() {
    const [meta, setMeta] = useState(metaCache);
    const [error, setError] = useState('');
    useEffect(() => {
        if (metaCache) return;
        metaPromise = metaPromise || api.jobMeta();
        metaPromise
            .then((m) => {
                metaCache = m;
                setMeta(m);
            })
            .catch((e) => {
                metaPromise = null;
                setError(e.message);
            });
    }, []);
    return { meta, error };
}

export const labelOf = (list, key) => list?.find((x) => x.key === key)?.label || key;

export const fmtDay = (ymd) => {
    if (!ymd) return 'No date';
    const [y, m, d] = ymd.split('-').map(Number);
    return new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(y, m - 1, d));
};

export const fmtCf = (n) => (Math.round(Number(n) * 10) / 10).toLocaleString('en-US');
export const fmtLbs = (n) => Number(n).toLocaleString('en-US');

export const formatPhoneInput = (value) => {
    let d = value.replace(/\D/g, '');
    if (d.length === 11 && d.startsWith('1')) d = d.slice(1);
    d = d.slice(0, 10);
    if (d.length < 4) return d;
    if (d.length < 7) return `(${d.slice(0, 3)}) ${d.slice(3)}`;
    return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
};

export const WRAPS = [
    { key: '', label: 'None' },
    { key: 'blanket', label: 'Blanket' },
    { key: 'carton', label: 'Carton' },
    { key: 'crate', label: 'Crate' }
];

export const STAGE_STATUS = { pending: 'Not started', in_progress: 'In progress', done: 'Done' };
