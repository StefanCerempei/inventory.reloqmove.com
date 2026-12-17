// Listele fixe ale inventarului: selecțiile jobului, etapele, codurile de stare, materialele și catalogul inițial.
// Frontend-ul le primește prin GET /api/jobs/meta, deci sunt definite într-un singur loc.

export const LBS_PER_CF = 7; // greutatea estimată: 7 lbs pentru fiecare CF

export const SERVICE_TYPES = [
    { key: 'residential', label: 'Residential' },
    { key: 'commercial', label: 'Commercial' },
    { key: 'white_glove', label: 'White Glove' },
    { key: 'high_value', label: 'High Value Moving' }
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

/** Catalogul inițial (volum standard în CF). Biroul îl va putea modifica din pagina Catalog. */
export const CATALOG_SEED = [
    // Living room
    ['Sofa, 3 cushion', 'Living room', 35, 'L'],
    ['Loveseat', 'Living room', 25, 'L'],
    ['Sectional, per section', 'Living room', 30, 'L'],
    ['Sleeper sofa', 'Living room', 50, 'XL'],
    ['Armchair', 'Living room', 15, 'M'],
    ['Recliner', 'Living room', 20, 'M'],
    ['Ottoman', 'Living room', 5, 'S'],
    ['Coffee table', 'Living room', 5, 'M'],
    ['End table', 'Living room', 5, 'S'],
    ['Console table', 'Living room', 8, 'M'],
    ['TV stand', 'Living room', 10, 'M'],
    ['Entertainment center', 'Living room', 40, 'XL'],
    ['Bookcase, small', 'Living room', 10, 'M'],
    ['Bookcase, large', 'Living room', 20, 'L'],
    ['Floor lamp', 'Living room', 3, 'S'],
    ['Table lamp', 'Living room', 2, 'S'],
    ['Rug, rolled', 'Living room', 5, 'M'],
    ['Mirror', 'Living room', 5, 'M'],
    ['Picture / painting', 'Living room', 3, 'S'],
    ['TV, up to 50"', 'Living room', 10, 'M'],
    ['TV, over 50"', 'Living room', 15, 'L'],
    ['Piano, upright', 'Living room', 70, 'XL'],
    ['Piano, grand', 'Living room', 80, 'XL'],
    ['Grandfather clock', 'Living room', 20, 'L'],
    // Dining room
    ['Dining table', 'Dining room', 30, 'L'],
    ['Dining chair', 'Dining room', 5, 'S'],
    ['China cabinet / hutch', 'Dining room', 50, 'XL'],
    ['Buffet / sideboard', 'Dining room', 30, 'L'],
    ['Bar stool', 'Dining room', 3, 'S'],
    // Bedroom
    ['Bed, King (mattress + box spring)', 'Bedroom', 70, 'XL'],
    ['Bed, Queen (mattress + box spring)', 'Bedroom', 60, 'XL'],
    ['Bed, Full (mattress + box spring)', 'Bedroom', 50, 'L'],
    ['Bed, Twin (mattress + box spring)', 'Bedroom', 35, 'L'],
    ['Bed frame', 'Bedroom', 10, 'M'],
    ['Headboard', 'Bedroom', 10, 'M'],
    ['Bunk bed', 'Bedroom', 50, 'XL'],
    ['Crib', 'Bedroom', 10, 'M'],
    ['Dresser', 'Bedroom', 30, 'L'],
    ['Dresser, large', 'Bedroom', 40, 'L'],
    ['Chest of drawers', 'Bedroom', 25, 'L'],
    ['Nightstand', 'Bedroom', 5, 'S'],
    ['Armoire / wardrobe', 'Bedroom', 40, 'XL'],
    ['Vanity', 'Bedroom', 20, 'M'],
    // Office
    ['Desk', 'Office', 22, 'L'],
    ['Desk, executive', 'Office', 35, 'XL'],
    ['Office chair', 'Office', 5, 'S'],
    ['File cabinet, 2 drawer', 'Office', 8, 'M'],
    ['File cabinet, 4 drawer', 'Office', 15, 'M'],
    ['Computer / monitor', 'Office', 3, 'S'],
    ['Printer', 'Office', 3, 'S'],
    ['Safe, small', 'Office', 10, 'M'],
    ['Safe, large', 'Office', 30, 'XL'],
    // Kitchen & appliances
    ['Refrigerator', 'Kitchen', 45, 'XL'],
    ['Refrigerator, large', 'Kitchen', 60, 'XL'],
    ['Freezer', 'Kitchen', 40, 'XL'],
    ['Stove / range', 'Kitchen', 30, 'L'],
    ['Dishwasher', 'Kitchen', 20, 'L'],
    ['Microwave', 'Kitchen', 3, 'S'],
    ['Washer', 'Laundry', 25, 'L'],
    ['Dryer', 'Laundry', 25, 'L'],
    ['Kitchen table', 'Kitchen', 15, 'M'],
    ['Kitchen chair', 'Kitchen', 4, 'S'],
    // Garage & outdoor
    ['Bicycle', 'Garage', 10, 'M'],
    ['Lawn mower', 'Garage', 15, 'M'],
    ['Grill', 'Outdoor', 10, 'M'],
    ['Patio table', 'Outdoor', 15, 'M'],
    ['Patio chair', 'Outdoor', 5, 'S'],
    ['Tool chest', 'Garage', 15, 'M'],
    ['Ladder', 'Garage', 5, 'M'],
    ['Treadmill', 'Garage', 40, 'XL'],
    ['Exercise bike', 'Garage', 20, 'L'],
    ['Weight bench', 'Garage', 15, 'M'],
    ['Pool table', 'Garage', 50, 'XL'],
    // Boxes
    ['Box, Small', 'Boxes', 1.5, 'S'],
    ['Box, Medium', 'Boxes', 3, 'S'],
    ['Box, Large', 'Boxes', 4.5, 'M'],
    ['Box, Wardrobe', 'Boxes', 10, 'M'],
    ['Box, Picture', 'Boxes', 4, 'M'],
    ['Box, TV', 'Boxes', 8, 'M'],
    ['Plastic tote', 'Boxes', 3, 'S']
];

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

/** Termenul de depozitare: 6 luni; biroul primește alertă cu 30 de zile înainte. */
export const STORAGE_LIMIT_DAYS = 183;
export const STORAGE_ALERT_DAYS = 30;

export const round2 = (n) => Math.round(Number(n) * 100) / 100;
