import React from 'react';
import courier from '../assets/fleet/courier.webp';
import vanSolo from '../assets/fleet/van_solo.webp';
import vanTeam from '../assets/fleet/van_team.webp';
import truck from '../assets/fleet/truck.webp';
import largeTruck from '../assets/fleet/large_truck.webp';

export const VEHICLE_PHOTOS = { courier, van_solo: vanSolo, van_team: vanTeam, truck, large_truck: largeTruck };

/** Alegerea vehiculului, cu pozele din app.reloqmove.com. Opțional: un tap din nou șterge alegerea. */
const VehiclePicker = ({ options, value, onChange }) => (
    <fieldset className="choice vehicle-pick">
        <legend>Vehicle type</legend>
        <div className="vehicle-options">
            {options.map((v) => {
                const on = value === v.key;
                return (
                    <button key={v.key} type="button" aria-pressed={on} className={on ? 'on' : ''} onClick={() => onChange(on ? '' : v.key)}>
                        <img src={VEHICLE_PHOTOS[v.key]} alt="" width="96" height="54" loading="lazy" />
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
