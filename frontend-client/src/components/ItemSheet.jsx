import React, { useEffect, useMemo, useRef, useState } from 'react';
import { WRAPS } from '../lib/jobs';
import { photoUrl } from '../api/client';
import { compressImage } from '../utils/photos';
import { ScanSticker } from './QrScanner';
import { indexCatalog, searchCatalog, highlight } from '../utils/catalogSearch';

const MAX_PHOTOS = 3;

const SIZES = ['S', 'M', 'L', 'XL'];

// Cutiile pentru „Carton”: tipul ales se adună în Packing materials
const BOXES = [
    { key: 'box_small', label: 'Small' },
    { key: 'box_medium', label: 'Medium' },
    { key: 'box_large', label: 'Large' },
    { key: 'box_wardrobe', label: 'Wardrobe' },
    { key: 'box_picture', label: 'Picture' },
    { key: 'box_tv', label: 'TV' }
];
const BOX_KEYS = BOXES.map((b) => b.key);

/** Cutia potrivită obiectului: TV → TV Box, tablou / oglindă → Picture Box, haine → Wardrobe, altfel după mărime. */
function suggestBox(name, size) {
    const n = String(name || '').toLowerCase();
    if (/\btv\b|television|monitor/.test(n)) return 'box_tv';
    if (/picture|painting|mirror|artwork|frame|canvas|poster/.test(n)) return 'box_picture';
    if (/wardrobe|clothes|clothing|hanging|garment|dress|suit/.test(n)) return 'box_wardrobe';
    if (size === 'S') return 'box_small';
    if (size === 'L' || size === 'XL') return 'box_large';
    return 'box_medium';
}

/** Materialele implicite ale protecției alese. */
function materialsFor(wrap, name, size) {
    if (wrap === 'blanket') return { blankets: 1 };
    if (wrap === 'crate') return { crating: 1 };
    if (wrap === 'carton') return { [suggestBox(name, size)]: 1 };
    return {};
}

/** − n + (cantitatea dintr-un material al obiectului). */
const Qty = ({ label, value, onChange, min = 1 }) => (
    <div className="stepper small">
        <button type="button" aria-label={`Less ${label}`} disabled={value <= min} onClick={() => onChange(value - 1)}>
            −
        </button>
        <input type="number" inputMode="numeric" min={min} aria-label={label} value={value} onChange={(e) => onChange(Math.max(min, Math.min(999, Math.floor(Number(e.target.value) || 0))))} />
        <button type="button" aria-label={`More ${label}`} disabled={value >= 999} onClick={() => onChange(value + 1)}>
            +
        </button>
    </div>
);

const blank = (stickerNo) => ({
    stickerNo: String(stickerNo),
    name: '',
    catalogId: null,
    size: null,
    packedBy: null,
    conditions: [],
    wrap: null,
    materials: {},
    cf: '',
    notes: ''
});

const fromItem = (item, stickerNo) => ({
    stickerNo: String(stickerNo ?? item.stickerNo),
    name: item.name,
    catalogId: item.catalogId,
    size: item.size,
    packedBy: item.packedBy,
    conditions: [...item.conditions],
    wrap: item.wrap,
    materials: { ...(item.materials || {}) },
    cf: String(item.cf),
    notes: item.notes
});

/**
 * Fereastra de adăugare / editare a unui obiect: căutare în catalog (sau scris de mână), sticker, mărime,
 * PBO / PBC, coduri de stare (mai multe), ambalare, volum CF și note.
 * mode: { type: 'new' } | { type: 'edit', item } | { type: 'copy', item }
 * Pozele: la un obiect existent se încarcă imediat; la unul nou se încarcă după salvare.
 * readOnly: inventarul e semnat — doar vizualizare (inclusiv pozele).
 */
const ItemSheet = ({ mode, meta, jobId, nextSticker, qr = false, photoIds = [], readOnly, onSave, onVoid, onDuplicate, onAddPhoto, onDeletePhoto, onClose }) => {
    const editing = mode.type === 'edit';
    const [pending, setPending] = useState([]); // poze alese pentru un obiect nou: { id, blob, url }
    const [photoBusy, setPhotoBusy] = useState(false);
    const fileRef = useRef(null);
    useEffect(() => () => pending.forEach((p) => URL.revokeObjectURL(p.url)), []); // eslint-disable-line react-hooks/exhaustive-deps
    const [f, setF] = useState(() =>
        mode.type === 'edit' ? fromItem(mode.item) : mode.type === 'copy' ? fromItem(mode.item, nextSticker) : blank(mode.stickerNo ?? nextSticker)
    );
    const [scanning, setScanning] = useState(false);
    const [showList, setShowList] = useState(false);
    const [showLegend, setShowLegend] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const nameRef = useRef(null);

    useEffect(() => {
        if (!editing && !readOnly) nameRef.current?.focus();
        const onKey = (e) => e.key === 'Escape' && !document.querySelector('.scan-sheet') && onClose();
        window.addEventListener('keydown', onKey);
        document.body.style.overflow = 'hidden';
        return () => {
            window.removeEventListener('keydown', onKey);
            document.body.style.overflow = '';
        };
    }, [editing, readOnly, onClose]);

    const set = (key, value) => setF((x) => ({ ...x, [key]: value }));

    const catalogIndex = useMemo(() => indexCatalog(meta.catalog), [meta.catalog]);
    const matches = useMemo(() => (f.catalogId ? [] : searchCatalog(catalogIndex, f.name, 8)), [catalogIndex, f.name, f.catalogId]);
    const [active, setActive] = useState(0);
    useEffect(() => setActive(0), [f.name]);

    const pick = (c) => {
        // Obiectele „Used before” nu au id în catalog: păstrăm numele și volumul folosite atunci.
        setF((x) => ({ ...x, name: c.name, catalogId: c.custom ? null : c.id, cf: String(c.cf), size: c.size || x.size }));
        setShowList(false);
    };

    // Protecția aleasă propune materialele obiectului (se pot schimba mai jos)
    const chooseWrap = (wrap) => setF((x) => (x.wrap === wrap ? x : { ...x, wrap, materials: materialsFor(wrap, x.name, x.size) }));
    const setMaterial = (key, n) => setF((x) => ({ ...x, materials: { ...x.materials, [key]: n } }));
    const boxKey = BOX_KEYS.find((k) => f.materials?.[k] > 0) || null;
    const pickBox = (key) => setF((x) => ({ ...x, materials: { [key]: (boxKey && x.materials[boxKey]) || 1 } }));

    const toggleCode = (code) =>
        setF((x) => ({ ...x, conditions: x.conditions.includes(code) ? x.conditions.filter((c) => c !== code) : [...x.conditions, code] }));

    const submit = async (addNext) => {
        if (!f.name.trim()) return setError('Enter what the item is.');
        if (!(Number(f.stickerNo) >= 1)) return setError('Enter the sticker number.');
        setBusy(true);
        setError('');
        try {
            const materials = f.wrap ? Object.fromEntries(Object.entries(f.materials || {}).filter(([, n]) => n > 0)) : {};
            await onSave({ ...f, materials, stickerNo: Number(f.stickerNo), cf: Number(f.cf) || 0 }, addNext, pending.map((p) => p.blob));
            if (addNext) {
                pending.forEach((p) => URL.revokeObjectURL(p.url));
                setPending([]);
                setBusy(false);
                if (qr) {
                    // Stickerele QR nu sunt neapărat în ordine: scanăm următorul.
                    setF(blank(''));
                    setScanning(true);
                } else {
                    setF(blank(Number(f.stickerNo) + 1));
                    nameRef.current?.focus();
                }
            }
        } catch (err) {
            setError(err.message);
            setBusy(false);
        }
    };

    const photoCount = editing ? photoIds.length : pending.length;
    const choosePhotos = async (e) => {
        const files = [...(e.target.files || [])];
        e.target.value = '';
        if (!files.length) return;
        const room = MAX_PHOTOS - photoCount;
        if (files.length > room) setError(`Up to ${MAX_PHOTOS} photos per item.`);
        setPhotoBusy(true);
        try {
            for (const file of files.slice(0, room)) {
                const blob = await compressImage(file);
                if (editing) await onAddPhoto(mode.item, blob);
                else setPending((list) => [...list, { id: `${Date.now()}-${Math.random()}`, blob, url: URL.createObjectURL(blob) }]);
            }
            if (files.length <= room) setError('');
        } catch (err) {
            setError(err.message);
        }
        setPhotoBusy(false);
    };
    const removePhoto = async (photo) => {
        if (!editing) {
            URL.revokeObjectURL(photo.url);
            return setPending((list) => list.filter((p) => p.id !== photo.id));
        }
        if (!window.confirm('Delete this photo?')) return;
        try {
            await onDeletePhoto(photo.id);
        } catch (err) {
            setError(err.message);
        }
    };
    const thumbs = editing ? photoIds.map((id) => ({ id, url: photoUrl(jobId, id) })) : pending;

    const title = readOnly ? `Sticker #${mode.item.stickerNo}` : editing ? `Sticker #${mode.item.stickerNo}` : mode.type === 'copy' ? 'Duplicate item' : 'Add item';

    return (
        <>
        <div className="sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
            <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
                <div className="sheet-head">
                    <h2>{title}</h2>
                    <button type="button" className="btn ghost small" onClick={onClose}>
                        Close
                    </button>
                </div>

                <form
                    className="sheet-body form"
                    onSubmit={(e) => {
                        e.preventDefault();
                        submit(false);
                    }}
                    noValidate
                >
                    {mode.note && <p className="notice">{mode.note}</p>}
                    <fieldset className="plain" disabled={readOnly}>
                    <div className="item-top">
                        <label className="field sticker-field">
                            <span>Sticker #</span>
                            <span className="sticker-input">
                                <input type="number" inputMode="numeric" min="1" value={f.stickerNo} onChange={(e) => set('stickerNo', e.target.value)} />
                                {qr && !readOnly && !editing && (
                                    <button type="button" className="scan-btn" aria-label="Scan sticker QR" onClick={() => setScanning(true)}>
                                        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                                            <path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M4 12h16" />
                                        </svg>
                                    </button>
                                )}
                            </span>
                        </label>
                        <div className="field item-name">
                            <label htmlFor="item-name">Item</label>
                            <input
                                id="item-name"
                                ref={nameRef}
                                value={f.name}
                                placeholder="Search catalog or type it"
                                autoComplete="off"
                                onChange={(e) => {
                                    setF((x) => ({ ...x, name: e.target.value, catalogId: null }));
                                    setShowList(true);
                                }}
                                onFocus={() => setShowList(true)}
                                onBlur={() => setTimeout(() => setShowList(false), 150)}
                                onKeyDown={(e) => {
                                    if (!showList || !matches.length) return;
                                    if (e.key === 'ArrowDown') {
                                        e.preventDefault();
                                        setActive((i) => (i + 1) % matches.length);
                                    } else if (e.key === 'ArrowUp') {
                                        e.preventDefault();
                                        setActive((i) => (i - 1 + matches.length) % matches.length);
                                    } else if (e.key === 'Enter') {
                                        e.preventDefault();
                                        pick(matches[active].item);
                                    } else if (e.key === 'Escape') {
                                        e.stopPropagation();
                                        setShowList(false);
                                    }
                                }}
                                role="combobox"
                                aria-expanded={showList && matches.length > 0}
                                aria-controls="item-suggest"
                                aria-autocomplete="list"
                            />
                            {showList && matches.length > 0 && (
                                <ul className="suggest" role="listbox" id="item-suggest">
                                    {matches.map(({ item: c, viaAlias }, i) => (
                                        <li key={c.id} role="option" aria-selected={i === active}>
                                            <button
                                                type="button"
                                                className={i === active ? 'active' : ''}
                                                onMouseDown={(e) => e.preventDefault()}
                                                onMouseEnter={() => setActive(i)}
                                                onClick={() => pick(c)}
                                            >
                                                <span className="suggest-name">
                                                    {highlight(c.name, f.name).map((p, k) => (p.hit ? <mark key={k}>{p.text}</mark> : <React.Fragment key={k}>{p.text}</React.Fragment>))}
                                                </span>
                                                <small>
                                                    {c.custom ? 'Used before' : c.room}
                                                    {c.size ? ` · ${c.size}` : ''} · {c.cf} CF
                                                    {viaAlias && c.aliases ? ` · also: ${c.aliases.split(',').slice(0, 2).map((x) => x.trim()).join(', ')}` : ''}
                                                </small>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    </div>

                    <div className="grid-2">
                        <div className="field">
                            <span>Size</span>
                            <div className="pills">
                                {SIZES.map((s) => (
                                    <button key={s} type="button" aria-pressed={f.size === s} className={f.size === s ? 'on' : ''} onClick={() => set('size', f.size === s ? null : s)}>
                                        {s}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <div className="field">
                            <span>Packed by</span>
                            <div className="pills">
                                {[
                                    ['PBO', 'Owner'],
                                    ['PBC', 'Carrier']
                                ].map(([k, l]) => (
                                    <button key={k} type="button" aria-pressed={f.packedBy === k} className={f.packedBy === k ? 'on' : ''} onClick={() => set('packedBy', f.packedBy === k ? null : k)} title={`Packed by ${l}`}>
                                        {k}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>

                    <div className="field">
                        <span className="field-row">
                            Condition at pickup
                            <button type="button" className="link-btn" onClick={() => setShowLegend((v) => !v)}>
                                {showLegend ? 'Hide legend' : 'Legend'}
                            </button>
                        </span>
                        <div className="codes">
                            {meta.conditionCodes.map((c) => (
                                <button
                                    key={c.code}
                                    type="button"
                                    aria-pressed={f.conditions.includes(c.code)}
                                    className={f.conditions.includes(c.code) ? 'on' : ''}
                                    onClick={() => toggleCode(c.code)}
                                    title={c.label}
                                >
                                    {c.code}
                                    {showLegend && <small>{c.label}</small>}
                                </button>
                            ))}
                        </div>
                        {f.conditions.length > 0 && (
                            <p className="muted small">{f.conditions.map((code) => meta.conditionCodes.find((c) => c.code === code)?.label).join(', ')}</p>
                        )}
                    </div>

                    <div className="grid-2">
                        <div className="field">
                            <span>Protection</span>
                            <div className="pills">
                                {WRAPS.map((w) => (
                                    <button key={w.key} type="button" aria-pressed={(f.wrap || '') === w.key} className={(f.wrap || '') === w.key ? 'on' : ''} onClick={() => chooseWrap(w.key || null)}>
                                        {w.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <label className="field">
                            <span>Volume (CF)</span>
                            <input type="number" inputMode="decimal" min="0" step="0.5" value={f.cf} onChange={(e) => set('cf', e.target.value)} placeholder="0" />
                        </label>
                    </div>

                    {f.wrap && (
                        <div className="item-materials">
                            <span className="item-materials-title">Packing materials for this item</span>
                            {f.wrap === 'blanket' && (
                                <div className="item-material-row">
                                    <span>Moving Blankets</span>
                                    <Qty label="Moving Blankets" value={f.materials.blankets || 1} onChange={(n) => setMaterial('blankets', n)} />
                                </div>
                            )}
                            {f.wrap === 'crate' && (
                                <div className="item-material-row">
                                    <span>Cardboard Crating</span>
                                    <Qty label="Cardboard Crating" value={f.materials.crating || 1} onChange={(n) => setMaterial('crating', n)} />
                                </div>
                            )}
                            {f.wrap === 'carton' && (
                                <>
                                    <div className="pills box-pills" role="radiogroup" aria-label="Box type">
                                        {BOXES.map((b) => (
                                            <button key={b.key} type="button" role="radio" aria-checked={boxKey === b.key} className={boxKey === b.key ? 'on' : ''} onClick={() => pickBox(b.key)}>
                                                {b.label}
                                            </button>
                                        ))}
                                    </div>
                                    {boxKey && (
                                        <div className="item-material-row">
                                            <span>{BOXES.find((b) => b.key === boxKey).label} Box</span>
                                            <Qty label="Boxes" value={f.materials[boxKey] || 1} onChange={(n) => setMaterial(boxKey, n)} />
                                        </div>
                                    )}
                                </>
                            )}
                            <p className="muted small">Added to the job’s Packing materials when you save.</p>
                        </div>
                    )}

                    <label className="field">
                        <span>Notes</span>
                        <textarea rows={2} maxLength={500} value={f.notes} onChange={(e) => set('notes', e.target.value)} />
                    </label>
                    </fieldset>

                    <div className="field">
                        <span>
                            Photos ({photoCount}/{MAX_PHOTOS})
                        </span>
                        <div className="photo-row">
                            {thumbs.map((p) => (
                                <div key={p.id} className="photo-thumb">
                                    <a href={p.url} target="_blank" rel="noreferrer">
                                        <img src={p.url} alt="Item photo" />
                                    </a>
                                    {!readOnly && (
                                        <button type="button" aria-label="Delete photo" onClick={() => removePhoto(p)}>
                                            ×
                                        </button>
                                    )}
                                </div>
                            ))}
                            {!readOnly && photoCount < MAX_PHOTOS && (
                                <button type="button" className="photo-add" onClick={() => fileRef.current?.click()} disabled={photoBusy}>
                                    {photoBusy ? 'Uploading…' : '+ Photo'}
                                </button>
                            )}
                            {readOnly && photoCount === 0 && <span className="muted small">No photos.</span>}
                        </div>
                        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={choosePhotos} />
                    </div>

                    {error && <p className="form-error" role="alert">{error}</p>}

                    {!readOnly && <div className="sheet-actions">
                        <button type="submit" className="btn primary" disabled={busy}>
                            {busy ? 'Saving…' : editing ? 'Save' : 'Add item'}
                        </button>
                        {!editing && (
                            <button type="button" className="btn ghost" disabled={busy} onClick={() => submit(true)}>
                                Add &amp; next
                            </button>
                        )}
                        {editing && (
                            <>
                                <button type="button" className="btn ghost" disabled={busy} onClick={() => onDuplicate(mode.item)}>
                                    Duplicate
                                </button>
                                <button type="button" className={`btn ${mode.item.voided ? 'ghost' : 'danger'}`} disabled={busy} onClick={() => onVoid(mode.item)}>
                                    {mode.item.voided ? 'Restore' : 'Void'}
                                </button>
                            </>
                        )}
                    </div>}
                </form>
            </div>
        </div>
        {scanning && (
            <ScanSticker
                title={editing ? 'Scan sticker' : 'Scan the next sticker'}
                onSticker={(n) => {
                    set('stickerNo', String(n));
                    setScanning(false);
                    setTimeout(() => nameRef.current?.focus(), 50);
                }}
                onClose={() => setScanning(false)}
            />
        )}
        </>
    );
};

export default ItemSheet;
