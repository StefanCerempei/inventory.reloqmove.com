import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import { fmtCf } from '../lib/jobs';
import '../styles/Jobs.css';
import '../styles/Office.css';

const SIZES = ['', 'S', 'M', 'L', 'XL'];
const EMPTY = { name: '', room: '', cf: '', size: '', active: true };

/** Formular pentru un obiect din catalog (nou sau editare). */
const ItemForm = ({ initial, rooms, onSave, onCancel }) => {
    const [form, setForm] = useState(initial);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

    const submit = async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
            await onSave({ name: form.name.trim(), room: form.room.trim(), cf: Number(form.cf), size: form.size || null, active: form.active });
        } catch (err) {
            setError(err.message);
            setBusy(false);
        }
    };

    return (
        <form className="catalog-form" onSubmit={submit}>
            <label className="field name">
                <span>Name</span>
                <input value={form.name} onChange={set('name')} maxLength={120} required autoFocus />
            </label>
            <label className="field">
                <span>Room</span>
                <input value={form.room} onChange={set('room')} maxLength={40} list="catalog-rooms" />
            </label>
            <label className="field">
                <span>CF</span>
                <input type="number" inputMode="decimal" step="0.5" min="0" max="9999" value={form.cf} onChange={set('cf')} required />
            </label>
            <label className="field">
                <span>Size</span>
                <select value={form.size || ''} onChange={set('size')}>
                    {SIZES.map((s) => (
                        <option key={s} value={s}>
                            {s || '—'}
                        </option>
                    ))}
                </select>
            </label>
            <label className="check">
                <input type="checkbox" checked={form.active} onChange={set('active')} />
                <span>Shown to drivers</span>
            </label>
            <datalist id="catalog-rooms">
                {rooms.map((r) => (
                    <option key={r} value={r} />
                ))}
            </datalist>
            {error && <p className="form-error">{error}</p>}
            <div className="catalog-form-actions">
                <button type="button" className="btn ghost" onClick={onCancel}>
                    Cancel
                </button>
                <button type="submit" className="btn primary" disabled={busy || !form.name.trim() || form.cf === ''}>
                    {busy ? 'Saving…' : 'Save'}
                </button>
            </div>
        </form>
    );
};

/** Catalogul de obiecte pe care le aleg șoferii la inventar (nume, cameră, CF). */
const CatalogPage = () => {
    const [items, setItems] = useState(null);
    const [error, setError] = useState('');
    const [query, setQuery] = useState('');
    const [editing, setEditing] = useState(null); // 'new' | id
    const [saved, setSaved] = useState('');

    const load = () => api.catalog().then((r) => setItems(r.items)).catch((e) => setError(e.message));
    useEffect(() => {
        load();
    }, []);

    const rooms = useMemo(() => [...new Set((items || []).map((i) => i.room).filter(Boolean))].sort(), [items]);
    const shown = useMemo(() => {
        const q = query.trim().toLowerCase();
        return (items || []).filter((i) => !q || i.name.toLowerCase().includes(q) || (i.room || '').toLowerCase().includes(q));
    }, [items, query]);

    const save = async (data) => {
        if (editing === 'new') await api.addCatalogItem(data);
        else await api.updateCatalogItem(editing, data);
        setSaved(`“${data.name}” saved.`);
        setEditing(null);
        await load();
    };

    return (
        <section className="page">
            <div className="page-head">
                <div>
                    <h1>Catalog</h1>
                    <p className="muted">The items drivers pick from during inventory. Volume (CF) fills in automatically.</p>
                </div>
                {editing !== 'new' && (
                    <button type="button" className="btn primary" onClick={() => { setSaved(''); setEditing('new'); }}>
                        Add item
                    </button>
                )}
            </div>
            {error && <p className="form-error">{error}</p>}
            {saved && <p className="form-success">{saved}</p>}
            {editing === 'new' && (
                <div className="card">
                    <h2>New item</h2>
                    <ItemForm initial={EMPTY} rooms={rooms} onSave={save} onCancel={() => setEditing(null)} />
                </div>
            )}
            {!items ? (
                !error && <p className="muted">Loading…</p>
            ) : (
                <>
                    <input className="catalog-search" type="search" placeholder={`Search ${items.length} items…`} value={query} onChange={(e) => setQuery(e.target.value)} />
                    <ul className="catalog-list">
                        {shown.map((i) =>
                            editing === i.id ? (
                                <li key={i.id} className="editing">
                                    <ItemForm initial={{ ...i, room: i.room || '', size: i.size || '', cf: String(i.cf) }} rooms={rooms} onSave={save} onCancel={() => setEditing(null)} />
                                </li>
                            ) : (
                                <li key={i.id} className={i.active ? '' : 'off'}>
                                    <span className="catalog-name">
                                        <strong>{i.name}</strong>
                                        <small>
                                            {[i.room, i.size, i.active ? null : 'Hidden'].filter(Boolean).join(' · ') || '—'}
                                        </small>
                                    </span>
                                    <span className="catalog-cf">{fmtCf(i.cf)} CF</span>
                                    <button type="button" className="btn ghost small" onClick={() => { setSaved(''); setEditing(i.id); }}>
                                        Edit
                                    </button>
                                </li>
                            )
                        )}
                        {shown.length === 0 && <li className="empty">No items match “{query}”.</li>}
                    </ul>
                </>
            )}
        </section>
    );
};

export default CatalogPage;
