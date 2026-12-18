// Căutarea în catalog pentru câmpul „Item”: cele mai potrivite primele, după nume și alte denumiri
// (ex. „fridge” → Refrigerator, „couch” → Sofa), fără să conteze pluralul sau semnele de punctuație.

const norm = (s) =>
    String(s || '')
        .toLowerCase()
        .replace(/["'’]/g, '')
        .replace(/[^a-z0-9.]+/g, ' ')
        .trim();

const words = (s) => norm(s).split(' ').filter(Boolean);
const singular = (w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);

/** Pregătește catalogul o singură dată (cuvintele din nume și din alte denumiri). */
export function indexCatalog(catalog) {
    return catalog.map((c) => ({
        item: c,
        name: norm(c.name),
        nameWords: words(c.name),
        aliasWords: words(c.aliases),
        aliasText: norm(c.aliases),
        firstAlias: norm(String(c.aliases || '').split(',')[0]),
        room: norm(c.room)
    }));
}

const wordHit = (list, t) => list.some((w) => w.startsWith(t) || singular(w).startsWith(t));

/** Întoarce cele mai potrivite obiecte pentru textul scris (max `limit`). */
export function searchCatalog(index, query, limit = 8) {
    const q = norm(query);
    if (!q) return [];
    const tokens = q.split(' ').map(singular);
    const out = [];
    for (const e of index) {
        let score = 0;
        let viaAlias = false;
        let ok = true;
        for (const t of tokens) {
            if (e.nameWords.includes(t) || e.nameWords.map(singular).includes(t)) score += 24;
            else if (wordHit(e.nameWords, t)) score += 20;
            else if (e.aliasWords.includes(t) || e.aliasWords.map(singular).includes(t)) {
                score += 22;
                viaAlias = true;
            } else if (wordHit(e.aliasWords, t)) {
                score += 12;
                viaAlias = true;
            } else if (e.name.includes(t)) score += 6;
            else if (e.aliasText.includes(t) || e.room.startsWith(t)) {
                score += 3;
                viaAlias = true;
            } else {
                ok = false;
                break;
            }
        }
        if (!ok) continue;
        if (e.name === q) score += 200;
        else if (e.name.startsWith(q)) score += 80;
        else if (e.nameWords[0]?.startsWith(tokens[0])) score += 30;
        // Denumirea alternativă principală (ex. „fridge” pentru Refrigerator) urcă obiectul în față.
        if (e.firstAlias && (e.firstAlias === q || singular(e.firstAlias) === singular(q))) score += 20;
        score -= e.name.length / 20; // la egalitate, numele mai scurt (mai general) primul
        if (e.item.custom) score -= 2;
        out.push({ item: e.item, score, viaAlias });
    }
    out.sort((a, b) => b.score - a.score);
    return out.slice(0, limit);
}

/** Împarte numele în bucăți, marcând începuturile de cuvânt care se potrivesc cu textul scris. */
export function highlight(name, query) {
    const tokens = words(query).map(singular).filter((t) => t.length > 0);
    if (!tokens.length) return [{ text: name, hit: false }];
    const parts = [];
    const re = /[A-Za-z0-9.]+|[^A-Za-z0-9.]+/g;
    let m;
    while ((m = re.exec(name))) {
        const w = m[0];
        const lw = w.toLowerCase();
        const t = tokens.find((x) => lw.startsWith(x));
        if (t && /[a-z0-9]/i.test(w[0])) {
            parts.push({ text: w.slice(0, t.length), hit: true });
            if (w.length > t.length) parts.push({ text: w.slice(t.length), hit: false });
        } else parts.push({ text: w, hit: false });
    }
    return parts;
}
