import React from 'react';

/** Alegerea vehiculului (fără poze). Opțional: un tap din nou șterge alegerea. */
const VehiclePicker = ({ options, value, onChange }) => (
    <fieldset className="choice vehicle-pick">
        <legend>Vehicle type</legend>
        <div className="vehicle-options">
            {options.map((v) => {
                const on = value === v.key;
                return (
                    <button key={v.key} type="button" aria-pressed={on} className={on ? 'on' : ''} onClick={() => onChange(on ? '' : v.key)}>
                        <span className="vehicle-text">
                            <strong>{v.label}</strong>
                            <small>{v.crew}</small>
                        </span>
                        <span className="vehicle-radio" aria-hidden="true" />
                    </button>
                );
            })}
        </div>
        <p className="muted small">{value ? 'Tap again to clear.' : 'Optional. The vehicle used for this move.'}</p>
    </fieldset>
);

export default VehiclePicker;
