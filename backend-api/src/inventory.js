// Listele fixe ale inventarului: selecțiile jobului, etapele, codurile de stare, materialele și catalogul inițial.
// Frontend-ul le primește prin GET /api/jobs/meta, deci sunt definite într-un singur loc.

export const LBS_PER_CF = 7; // greutatea estimată: 7 lbs pentru fiecare CF

export const SERVICE_TYPES = [
    { key: 'residential', label: 'Residential' },
    { key: 'commercial', label: 'Commercial' },
    { key: 'white_glove', label: 'White Glove' },
    { key: 'high_value', label: 'High Value Moving' }
];

/** Vehiculul folosit la mutare (opțional pe job). */
export const VEHICLE_TYPES = [
    { key: 'cargo_van', label: 'Cargo Van' },
    { key: 'box_16', label: '16 ft Box Truck' },
    { key: 'box_20', label: '20 ft Box Truck' },
    { key: 'box_26', label: '26 ft Box Truck' },
    { key: 'trailer_53', label: '53 ft Tractor-Trailer' }
];

export const MOVE_TYPES = [
    { key: 'local', label: 'Local' },
    { key: 'interstate', label: 'Out-of-State' }
];

export const STAGES = {
    pickup: 'Pickup / Loading',
    warehouse_in: 'Warehouse Unloading',
    warehouse_out: 'Warehouse Loading',
    delivery: 'Final Delivery'
};

/** Etapele generate automat după Storage in Transit. */
export const stagesFor = (storage) => (storage ? ['pickup', 'warehouse_in', 'warehouse_out', 'delivery'] : ['pickup', 'delivery']);

/** Codurile de stare standard din inventarele de mutări (pot fi mai multe pe același obiect). */
export const CONDITION_CODES = [
    ['BE', 'Bent'],
    ['BR', 'Broken'],
    ['BU', 'Burned'],
    ['CH', 'Chipped'],
    ['CU', 'Contents unknown'],
    ['D', 'Dented'],
    ['F', 'Faded'],
    ['G', 'Gouged'],
    ['L', 'Loose'],
    ['M', 'Marred'],
    ['MI', 'Mildew'],
    ['R', 'Rubbed'],
    ['RU', 'Rusted'],
    ['SC', 'Scratched'],
    ['SH', 'Short'],
    ['SO', 'Soiled'],
    ['T', 'Torn'],
    ['W', 'Badly worn'],
    ['Z', 'Cracked']
].map(([code, label]) => ({ code, label }));
export const CONDITION_SET = new Set(CONDITION_CODES.map((c) => c.code));

/** Materialele de ambalare: pături și cutii pe categorii, Cardboard Crating separat. */
export const MATERIALS = [
    { key: 'blankets', label: 'Moving Blankets' },
    { key: 'box_small', label: 'Small Box' },
    { key: 'box_medium', label: 'Medium Box' },
    { key: 'box_large', label: 'Large Box' },
    { key: 'box_wardrobe', label: 'Wardrobe Box' },
    { key: 'box_picture', label: 'Picture Box' },
    { key: 'box_tv', label: 'TV Box' },
    { key: 'crating', label: 'Cardboard Crating' }
];
export const MATERIAL_KEYS = MATERIALS.map((m) => m.key);

export const SIGNATURE_KINDS = ['pickup_customer', 'pickup_carrier', 'delivery_customer', 'delivery_carrier'];
export const SIGNATURE_LABELS = {
    pickup_customer: 'Pickup – Customer',
    pickup_carrier: 'Pickup – Carrier',
    delivery_customer: 'Delivery – Customer',
    delivery_carrier: 'Delivery – Carrier'
};

/** Textul de acord pe care clientul îl semnează la preluare (îl va confirma Dan). */
export const PICKUP_AGREEMENT =
    'I have reviewed this inventory. The items listed, their sticker numbers and their described condition at pickup are correct and complete. ' +
    'I understand that items not listed on this inventory were not received by RELOQ Moving Services LLC, and that this inventory will be used ' +
    'to verify every item at delivery.';

/** Textul pe care clientul îl semnează la livrare (Delivery – Customer). Îl va confirma Dan. */
export const DELIVERY_AGREEMENT =
    'I confirm that the items checked on this inventory were delivered. Any missing or damaged items are listed in the delivery report ' +
    'above, which I have reviewed.';

/** Cine predă și cine primește la etapele de depozit. */
export const HANDOVER = {
    warehouse_in: { handed: 'Handed over by (crew)', received: 'Received by (warehouse)' },
    warehouse_out: { handed: 'Handed over by (warehouse)', received: 'Received by (crew)' }
};

export const round2 = (n) => Math.round(Number(n) * 100) / 100;
