// Sugestii de adrese pentru joburi (Pickup / Delivery / Warehouse). Două surse, adresele exacte primele:
//   1. US Census Geocoder — registrul oficial al SUA, cu numerele caselor (gratuit, fără cheie);
//   2. Photon (OpenStreetMap) — locuri, clădiri, străzi.
// Toată țara (joburile pot fi Out-of-State), cu prioritate pentru zona Boston.
const CENSUS_URL = 'https://geocoding.geo.census.gov/geocoder/locations/onelineaddress';
const PHOTON_URL = 'https://photon.komoot.io/api/';
const BIAS = { lat: 42.36, lon: -71.06 };

const STATE_ABBR = {
    Alabama: 'AL', Alaska: 'AK', Arizona: 'AZ', Arkansas: 'AR', California: 'CA', Colorado: 'CO', Connecticut: 'CT', Delaware: 'DE',
    'District of Columbia': 'DC', Florida: 'FL', Georgia: 'GA', Hawaii: 'HI', Idaho: 'ID', Illinois: 'IL', Indiana: 'IN', Iowa: 'IA',
    Kansas: 'KS', Kentucky: 'KY', Louisiana: 'LA', Maine: 'ME', Maryland: 'MD', Massachusetts: 'MA', Michigan: 'MI', Minnesota: 'MN',
    Mississippi: 'MS', Missouri: 'MO', Montana: 'MT', Nebraska: 'NE', Nevada: 'NV', 'New Hampshire': 'NH', 'New Jersey': 'NJ',
    'New Mexico': 'NM', 'New York': 'NY', 'North Carolina': 'NC', 'North Dakota': 'ND', Ohio: 'OH', Oklahoma: 'OK', Oregon: 'OR',
    Pennsylvania: 'PA', 'Rhode Island': 'RI', 'South Carolina': 'SC', 'South Dakota': 'SD', Tennessee: 'TN', Texas: 'TX', Utah: 'UT',
    Vermont: 'VT', Virginia: 'VA', Washington: 'WA', 'West Virginia': 'WV', Wisconsin: 'WI', Wyoming: 'WY'
};

/** „98 MOUNTAIN GATE RD” → „98 Mountain Gate Rd”. */
const titleCase = (s) =>
    String(s || '')
        .toLowerCase()
        .replace(/\b([a-z])([a-z]*)/g, (m, a, b) => (/^(ne|nw|se|sw)$/.test(m) ? m.toUpperCase() : a.toUpperCase() + b));

/** Numărul casei de la începutul căutării („98 Mountain…” → „98”). */
const leadingHouseNumber = (q) => /^\s*(\d+[A-Za-z]?(?:-\d+[A-Za-z]?)?)\s+\S/.exec(q)?.[1] || null;

async function fetchJson(url, ms = 6000) {
    const res = await fetch(url, {
        signal: AbortSignal.timeout(ms),
        headers: { 'User-Agent': 'RELOQ-inventory/1.0 (+https://reloqmove.com)', Accept: 'application/json' }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
}

async function censusSearch(q) {
    const params = new URLSearchParams({ address: q, benchmark: 'Public_AR_Current', format: 'json' });
    const data = await fetchJson(`${CENSUS_URL}?${params}`);
    return (data?.result?.addressMatches || [])
        .map((m) => {
            const [street, city, state, zip] = String(m.matchedAddress || '').split(',').map((s) => s.trim());
            if (!street) return null;
            return { title: titleCase(street), subtitle: [titleCase(city), [state, zip].filter(Boolean).join(' ')].filter(Boolean).join(', ') };
        })
        .filter(Boolean);
}

async function photonSearch(q, houseNumber) {
    const params = new URLSearchParams({ q, limit: '10', lang: 'en', lat: String(BIAS.lat), lon: String(BIAS.lon) });
    const data = await fetchJson(`${PHOTON_URL}?${params}`);
    return (data?.features || [])
        .map((f) => {
            const p = f.properties || {};
            if (p.countrycode !== 'US') return null;
            const isStreet = !p.housenumber && (p.osm_key === 'highway' || (p.street && !p.name) || p.type === 'street');
            const streetName = p.street || (p.osm_key === 'highway' ? p.name : null);
            const number = p.housenumber || (isStreet && houseNumber ? houseNumber : null);
            const streetLine = streetName ? [number, streetName].filter(Boolean).join(' ') : null;
            const title = p.name && p.name !== streetName && p.osm_key !== 'highway' ? p.name : streetLine || p.name || p.city || '';
            const stateZip = [STATE_ABBR[p.state] || p.state, p.postcode].filter(Boolean).join(' ');
            const locality = p.city || p.town || p.village || p.district || p.county;
            const subtitle = [title !== streetLine ? streetLine : null, locality, stateZip].filter(Boolean).join(', ');
            return { title, subtitle, approximate: Boolean(number && !p.housenumber) };
        })
        .filter((s) => s && s.title);
}

/** Până la 6 sugestii: { title, subtitle, address }. */
export async function searchAddresses(q) {
    const houseNumber = leadingHouseNumber(q);
    const [census, photon] = await Promise.allSettled([houseNumber ? censusSearch(q) : Promise.resolve([]), photonSearch(q, houseNumber)]);
    if (census.status === 'rejected' && photon.status === 'rejected') throw new Error('Address search is unavailable right now.');
    const exact = census.value || [];
    const osm = (photon.value || []).filter((s) => !(exact.length && s.approximate));
    const seen = new Set();
    const out = [];
    for (const s of [...exact, ...osm]) {
        const address = [s.title, s.subtitle].filter(Boolean).join(', ');
        if (seen.has(address.toLowerCase())) continue;
        seen.add(address.toLowerCase());
        out.push({ title: s.title, subtitle: s.subtitle, address });
    }
    return out.slice(0, 6);
}
