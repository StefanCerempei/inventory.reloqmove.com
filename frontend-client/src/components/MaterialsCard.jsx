import React, { useEffect, useState } from 'react';

/** Materialele de ambalare: pături, cutii pe categorii, Cardboard Crating. Salvare explicită. */
const MaterialsCard = ({ meta, materials, disabled, onSave }) => {
    const [values, setValues] = useState(materials);
    const [busy, setBusy] = useState(false);
    const [note, setNote] = useState('');
    useEffect(() => setValues(materials), [materials]);

    const dirty = meta.materials.some((m) => (values[m.key] || 0) !== (materials[m.key] || 0));
    const change = (key, n) => {
        setNote('');
        setValues((v) => ({ ...v, [key]: Math.max(0, Math.min(9999, n)) }));
    };

    const save = async () => {
        setBusy(true);
        setNote('');
        try {
            await onSave(values);
            setNote('Saved.');
        } catch (e) {
            setNote(e.message);
        }
        setBusy(false);
    };

    const boxes = meta.materials.filter((m) => m.key.startsWith('box_')).reduce((s, m) => s + (values[m.key] || 0), 0);

    return (
        <div className="card">
            <div className="card-head">
                <h2>Packing materials</h2>
                <span className="muted small">
                    {values.blankets || 0} {values.blankets === 1 ? 'blanket' : 'blankets'} · {boxes} {boxes === 1 ? 'box' : 'boxes'}
                </span>
            </div>
            <ul className="materials">
                {meta.materials.map((m) => (
                    <li key={m.key} className={m.key === 'crating' ? 'separate' : ''}>
                        <span>{m.label}</span>
                        <div className="stepper">
                            <button type="button" aria-label={`Less ${m.label}`} disabled={disabled || !values[m.key]} onClick={() => change(m.key, (values[m.key] || 0) - 1)}>
                                −
                            </button>
                            <input
                                type="number"
                                inputMode="numeric"
                                min="0"
                                aria-label={m.label}
                                value={values[m.key] || 0}
                                disabled={disabled}
                                onChange={(e) => change(m.key, Math.floor(Number(e.target.value) || 0))}
                            />
                            <button type="button" aria-label={`More ${m.label}`} disabled={disabled} onClick={() => change(m.key, (values[m.key] || 0) + 1)}>
                                +
                            </button>
                        </div>
                    </li>
                ))}
            </ul>
            {!disabled && (
                <div className="row materials-save">
                    <button type="button" className="btn primary small" disabled={!dirty || busy} onClick={save}>
                        {busy ? 'Saving…' : 'Save materials'}
                    </button>
                    {note && <span className="muted small">{note}</span>}
                </div>
            )}
        </div>
    );
};

export default MaterialsCard;
