import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import '../styles/Address.css';

/**
 * Câmp de adresă cu sugestii (registrul oficial al SUA + OpenStreetMap).
 * Adresa se poate scrie și liber („MIT Boston”): sugestiile doar ajută. onChange primește un eveniment ca un <input>.
 */
const AddressInput = ({ value, onChange, placeholder = 'Start typing an address…', ...rest }) => {
    const [results, setResults] = useState([]);
    const [open, setOpen] = useState(false);
    const [active, setActive] = useState(-1);
    const [loading, setLoading] = useState(false);
    const typed = useRef(false); // sugestii doar după ce scrie utilizatorul (nu la încărcarea jobului)
    const boxRef = useRef(null);
    const emit = (v) => onChange({ target: { value: v } });

    useEffect(() => {
        const q = String(value || '').trim();
        if (!typed.current || q.length < 3) {
            setResults([]);
            return undefined;
        }
        const ctrl = new AbortController();
        const t = setTimeout(() => {
            setLoading(true);
            api.geocode(q, ctrl.signal)
                .then((d) => {
                    setResults(d.results || []);
                    setActive(-1);
                    setOpen(true);
                })
                .catch(() => setResults([]))
                .finally(() => setLoading(false));
        }, 300);
        return () => {
            clearTimeout(t);
            ctrl.abort();
        };
    }, [value]);

    useEffect(() => {
        const close = (e) => boxRef.current && !boxRef.current.contains(e.target) && setOpen(false);
        document.addEventListener('pointerdown', close);
        return () => document.removeEventListener('pointerdown', close);
    }, []);

    const pick = (r) => {
        typed.current = false;
        emit(r.address);
        setResults([]);
        setOpen(false);
    };
    const onKeyDown = (e) => {
        if (!open || !results.length) return;
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => (a + 1) % results.length);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => (a <= 0 ? results.length - 1 : a - 1));
        } else if (e.key === 'Enter' && active >= 0) {
            e.preventDefault();
            pick(results[active]);
        } else if (e.key === 'Escape') setOpen(false);
    };

    return (
        <div className="addr" ref={boxRef}>
            <input
                {...rest}
                value={value}
                placeholder={placeholder}
                autoComplete="off"
                role="combobox"
                aria-expanded={open && results.length > 0}
                aria-autocomplete="list"
                onChange={(e) => {
                    typed.current = true;
                    emit(e.target.value);
                }}
                onFocus={() => results.length && setOpen(true)}
                onKeyDown={onKeyDown}
            />
            {loading && <span className="addr-spin" aria-hidden="true" />}
            {open && results.length > 0 && (
                <ul className="addr-list" role="listbox">
                    {results.map((r, i) => (
                        <li key={r.address} role="option" aria-selected={i === active}>
                            <button type="button" className={i === active ? 'on' : ''} onPointerDown={(e) => e.preventDefault()} onClick={() => pick(r)}>
                                <strong>{r.title}</strong>
                                {r.subtitle && <small>{r.subtitle}</small>}
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
};

export default AddressInput;
