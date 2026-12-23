// PDF-ul de inventar: antet RELOQ (fără adresă), datele jobului, tabelul obiectelor, totaluri, materiale,
// legenda codurilor de stare, textul de acord și cele 4 semnături (Pickup / Delivery – Customer / Carrier).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { CONDITION_CODES, MATERIALS, MOVE_TYPES, SERVICE_TYPES, SIGNATURE_LABELS, PICKUP_AGREEMENT, LBS_PER_CF } from './inventory.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const LOGO = path.join(here, '../assets/logo-color.png');

export const COMPANY = {
    name: 'RELOQ Moving Services LLC',
    phone: '(508) 816-7230',
    web: 'reloqmove.com',
    stateLicense: 'Massachusetts License 24HG10',
    federal: 'U.S. DOT No. 4182047 · MC No. 1623651' // doar la mutările interstatale
};

const NAVY = '#0B1F3B';
const RED = '#E4362C';
const GRAY = '#5F6A78';
const LINE = '#D3D9E0';
const TZ = 'America/New_York';

const labelOf = (list, key) => list.find((x) => x.key === key)?.label || key;
const fmtDateTime = (iso) =>
    iso
        ? new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso))
        : '';
const fmtDay = (ymd) => {
    if (!ymd) return '—';
    const [y, m, d] = ymd.split('-').map(Number);
    return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(y, m - 1, d));
};
// Fonturile standard ale PDF-ului nu au toate simbolurile
const clean = (v) => String(v ?? '').replace(/[→]/g, '->').replace(/[−]/g, '-').replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
const num = (n) => (Math.round(Number(n) * 10) / 10).toLocaleString('en-US');

/** Codul QR (PNG) spre pagina online a clientului. */
async function qrPng(url) {
    if (!url) return null;
    try {
        return await QRCode.toBuffer(url, { margin: 1, width: 220, errorCorrectionLevel: 'M' });
    } catch {
        return null;
    }
}

/** Blocul „View online”: codul QR și adresa paginii clientului. */
function onlineBlock(doc, { L, W, ensure }, qr, url, text) {
    if (!qr) return;
    ensure(86);
    doc.moveDown(1.2);
    const y = doc.y;
    doc.roundedRect(L, y, W, 76, 4).lineWidth(0.8).strokeColor(LINE).stroke();
    doc.image(qr, L + 10, y + 8, { width: 60 });
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(9.5).text('View online', L + 84, y + 16, { width: W - 100 });
    doc.fillColor(GRAY).font('Helvetica').fontSize(8.5).text(text, L + 84, doc.y + 2, { width: W - 100 });
    doc.fillColor('#1D4ED8').fontSize(8).text(url, L + 84, doc.y + 3, { width: W - 100, link: url, underline: false });
    doc.y = y + 76;
}

/** Pozele într-o grilă de câte 3, cu text sub fiecare. `photos` = [{ data: Buffer, caption }]. WebP nu e suportat de PDFKit → chenar cu text. */
function photoGrid(doc, { L, W, ensure }, photos, { perRow = 3, captionH = 14 } = {}) {
    const gap = 10;
    const cw = (W - gap * (perRow - 1)) / perRow;
    const ch = Math.round(cw * 0.75);
    let rowY = doc.y;
    photos.forEach((p, i) => {
        if (i % perRow === 0) {
            if (i) rowY += ch + captionH + gap;
            doc.y = rowY;
            ensure(ch + captionH + 4);
            rowY = doc.y;
        }
        const x = L + (i % perRow) * (cw + gap);
        doc.rect(x, rowY, cw, ch).fill('#F3F5F8');
        let ok = false;
        try {
            doc.image(p.data, x, rowY, { fit: [cw, ch], align: 'center', valign: 'center' });
            ok = true;
        } catch {
            // format necunoscut (ex. WebP)
        }
        if (!ok) doc.fillColor('#9AA4B1').font('Helvetica').fontSize(8).text('Photo not available in PDF', x, rowY + ch / 2 - 4, { width: cw, align: 'center' });
        doc.rect(x, rowY, cw, ch).lineWidth(0.6).strokeColor(LINE).stroke();
        if (p.caption) doc.fillColor('#111827').font('Helvetica-Bold').fontSize(8).text(clean(p.caption), x, rowY + ch + 3, { width: cw, height: captionH - 2, ellipsis: true, lineBreak: false });
    });
    if (photos.length) doc.y = rowY + ch + captionH;
}

/** Documentul comun: antetul RELOQ (fără adresă), titlul și numerele jobului. Subsolul se pune la final (finish). */
function openDoc(job, title) {
    const doc = new PDFDocument({
        size: 'LETTER',
        margin: 40,
        bufferPages: true,
        info: { Title: `RELOQ ${title} - Request #${job.requestNo}`, Author: COMPANY.name }
    });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    const done = new Promise((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

    const L = 40;
    const W = doc.page.width - 80;
    const bottom = () => doc.page.height - 56;
    const ensure = (h) => {
        if (doc.y + h > bottom()) {
            doc.addPage();
            doc.y = 40;
        }
    };
    const section = (name) => {
        ensure(50);
        doc.moveDown(0.9);
        doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(10).text(name.toUpperCase(), L, doc.y, { characterSpacing: 0.6 });
        const y = doc.y + 3;
        doc.moveTo(L, y).lineTo(L + W, y).lineWidth(1).strokeColor(LINE).stroke();
        doc.y = y + 7;
    };

    const top = 36;
    if (fs.existsSync(LOGO)) doc.image(LOGO, L, top, { height: 40 });
    else doc.fillColor(RED).font('Helvetica-Bold').fontSize(22).text('RELOQ', L, top);
    const right = [COMPANY.name, COMPANY.phone, COMPANY.stateLicense];
    if (job.moveType === 'interstate') right.push(COMPANY.federal);
    doc.font('Helvetica-Bold').fontSize(10).fillColor(NAVY).text(right[0], L, top, { width: W, align: 'right' });
    doc.font('Helvetica').fontSize(8.5).fillColor(GRAY);
    for (const line of right.slice(1)) doc.text(line, L, doc.y + 1, { width: W, align: 'right' });
    doc.y = Math.max(doc.y, top + 46) + 12;

    doc.rect(L, doc.y, W, 2).fill(RED);
    doc.y += 12;
    const titleY = doc.y;
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(17).text(title, L, titleY);
    doc.font('Helvetica').fontSize(9.5).fillColor(GRAY).text(`Request #${clean(job.requestNo)}${job.lotNo ? `   ·   LOT #${clean(job.lotNo)}` : ''}`, L, titleY + 3, {
        width: W,
        align: 'right'
    });
    doc.y = titleY + 26;

    const finish = () => {
        const range = doc.bufferedPageRange();
        for (let i = range.start; i < range.start + range.count; i++) {
            doc.switchToPage(i);
            doc.page.margins.bottom = 0; // altfel textul din subsol ar deschide o pagină nouă
            const fy = doc.page.height - 36;
            doc.fillColor('#9AA4B1').font('Helvetica').fontSize(7.5);
            doc.text(`${COMPANY.name} · ${COMPANY.phone} · ${COMPANY.web}`, L, fy, { width: W / 2, lineBreak: false });
            doc.text(`Request #${clean(job.requestNo)} · Page ${i - range.start + 1} of ${range.count}`, L + W / 2, fy, { width: W / 2, align: 'right', lineBreak: false });
        }
        doc.end();
        return done;
    };

    return { doc, L, W, bottom, ensure, section, finish };
}

// Materialele unui obiect, pe scurt, în coloana Protection
const MATERIAL_SHORT = { blankets: 'blanket', box_small: 'small box', box_medium: 'medium box', box_large: 'large box', box_wardrobe: 'wardrobe box', box_picture: 'picture box', box_tv: 'TV box', crating: 'crating' };

/** Construiește PDF-ul de inventar (Buffer). `images` = { pickup_customer: Buffer PNG, ... } */
export async function buildInventoryPdf(job, images = {}, { url, agreement, photos = [], photoCount = photos.length } = {}) {
    const qr = await qrPng(url);
    const { doc, L, W, bottom, ensure, section, finish } = openDoc(job, 'Household Goods Inventory');

    // ---------- Datele jobului (2 coloane) ----------
    const lead = job.team.find((t) => t.lead);
    const leftCol = [
        ['Customer', job.customerName],
        ['Phone', [job.customerPhone, job.customerPhone2].filter(Boolean).join(' · ') || '—'],
        ['Email', job.customerEmail || '—'],
        ['Pickup', job.pickupAddress || '—'],
        ['Delivery', job.deliveryAddress || '—']
    ];
    const rightCol = [
        ['Move date', fmtDay(job.moveDate)],
        ['Service', labelOf(SERVICE_TYPES, job.serviceType)],
        ['Move type', labelOf(MOVE_TYPES, job.moveType)],
        ['Storage in Transit', job.storageInTransit ? 'Yes' : 'No'],
        ...(job.storageInTransit && (job.warehouseName || job.warehouseAddress || job.warehouseUnit)
            ? [['Warehouse', [job.warehouseName, job.warehouseUnit && `Unit #${job.warehouseUnit}`, job.warehouseAddress].filter(Boolean).join(' · ')]]
            : []),
        ['Stickers', `${job.stickerType === 'qr' ? 'QR, ' : ''}${job.stickerColor || 'Any color'}, from #${job.stickerStart}`],
        ['Crew lead', lead ? lead.fullName : '—']
    ];
    const colW = (W - 20) / 2;
    const drawPairs = (pairs, x) => {
        let y = doc.y;
        for (const [k, v] of pairs) {
            doc.fillColor(GRAY).font('Helvetica').fontSize(8.5).text(k, x, y, { width: 82 });
            doc.fillColor('#111827').font('Helvetica-Bold').fontSize(8.5).text(clean(v), x + 84, y, { width: colW - 84 });
            y = Math.max(doc.y, y + 11) + 3;
        }
        return y;
    };
    const startY = doc.y;
    const yLeft = drawPairs(leftCol, L);
    doc.y = startY;
    const yRight = drawPairs(rightCol, L + colW + 20);
    doc.y = Math.max(yLeft, yRight);

    // ---------- Tabelul obiectelor ----------
    section('Inventory');
    const cols = [
        { key: 'sticker', title: 'No.', w: 40 },
        { key: 'name', title: 'Item', w: 140 },
        { key: 'size', title: 'Size', w: 30 },
        { key: 'pack', title: 'Packed', w: 40 },
        { key: 'cond', title: 'Condition', w: 72 },
        { key: 'wrap', title: 'Protection', w: 66 },
        { key: 'cf', title: 'CF', w: 34, align: 'right' },
        { key: 'notes', title: 'Notes', w: 0 }
    ];
    cols[cols.length - 1].w = W - cols.reduce((s, c) => s + c.w, 0);
    const header = () => {
        ensure(24);
        const y = doc.y;
        doc.rect(L, y, W, 16).fill('#EEF1F5');
        let x = L;
        doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(7.5);
        for (const c of cols) {
            doc.text(c.title.toUpperCase(), x + 4, y + 5, { width: c.w - 8, align: c.align || 'left' });
            x += c.w;
        }
        doc.y = y + 16;
    };
    header();
    const WRAP = { blanket: 'Blanket', carton: 'Carton', crate: 'Crate' };
    job.items.forEach((it, idx) => {
        const values = {
            sticker: String(it.stickerNo),
            name: it.name + (it.photoIds.length ? `  (${it.photoIds.length} photo${it.photoIds.length > 1 ? 's' : ''})` : ''),
            size: it.size || '',
            pack: it.packedBy || '',
            cond: it.conditions.join(' '),
            wrap: [WRAP[it.wrap], ...Object.entries(it.materials || {}).filter(([k]) => !(k === 'blankets' && it.wrap === 'blanket' && it.materials[k] === 1) && !(k === 'crating' && it.wrap === 'crate' && it.materials[k] === 1)).map(([k, n]) => `${n}× ${MATERIAL_SHORT[k] || k}`)].filter(Boolean).join(' · '),
            cf: it.voided ? 'VOID' : num(it.cf),
            notes: it.notes || ''
        };
        doc.font('Helvetica').fontSize(8.5);
        const h = Math.max(...cols.map((c) => doc.heightOfString(clean(values[c.key]), { width: c.w - 8 }))) + 8;
        if (doc.y + h > bottom()) {
            doc.addPage();
            doc.y = 40;
            header();
        }
        const y = doc.y;
        if (idx % 2 === 1) doc.rect(L, y, W, h).fill('#F8FAFC');
        let x = L;
        for (const c of cols) {
            doc.fillColor(it.voided ? '#9AA4B1' : c.key === 'sticker' ? NAVY : '#111827')
                .font(c.key === 'sticker' || (c.key === 'cf' && it.voided) ? 'Helvetica-Bold' : 'Helvetica')
                .fontSize(8.5)
                .text(clean(values[c.key]), x + 4, y + 4, { width: c.w - 8, align: c.align || 'left' });
            x += c.w;
        }
        if (it.voided) doc.moveTo(L + 4, y + h / 2).lineTo(L + cols[0].w + cols[1].w - 6, y + h / 2).lineWidth(0.6).strokeColor('#9AA4B1').stroke();
        doc.y = y + h;
        doc.moveTo(L, doc.y).lineTo(L + W, doc.y).lineWidth(0.4).strokeColor(LINE).stroke();
    });
    if (!job.items.length) doc.fillColor(GRAY).font('Helvetica').fontSize(9).text('No items.', L, doc.y + 6);

    // ---------- Totaluri și materiale ----------
    ensure(70);
    doc.moveDown(0.8);
    const boxY = doc.y;
    const boxW = (W - 20) / 3;
    [
        [`${job.totals.items}`, job.totals.items === 1 ? 'item' : 'items'],
        [`${num(job.totals.cf)} CF`, 'total volume'],
        [`${job.totals.weight.toLocaleString('en-US')} lbs`, `estimated weight (${LBS_PER_CF} lbs / CF)`]
    ].forEach(([v, l], i) => {
        const x = L + i * (boxW + 10);
        doc.roundedRect(x, boxY, boxW, 40, 4).lineWidth(0.8).strokeColor(LINE).stroke();
        doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(13).text(v, x + 10, boxY + 7, { width: boxW - 20 });
        doc.fillColor(GRAY).font('Helvetica').fontSize(8).text(l, x + 10, boxY + 25, { width: boxW - 20 });
    });
    doc.y = boxY + 40;
    if (job.totals.voided) doc.fillColor(GRAY).font('Helvetica').fontSize(8).text(`${job.totals.voided} voided item(s) are listed for the record and not counted.`, L, doc.y + 5);

    const used = MATERIALS.filter((m) => job.materials[m.key] > 0);
    section('Packing materials');
    if (!used.length) doc.fillColor(GRAY).font('Helvetica').fontSize(9).text('None recorded.', L, doc.y);
    else {
        const per = 4;
        const cw = W / per;
        used.forEach((m, i) => {
            if (i % per === 0) {
                if (i) doc.y += 14;
                ensure(16);
            }
            const y = doc.y;
            doc.fillColor('#111827').font('Helvetica').fontSize(9).text(`${m.label}: `, L + (i % per) * cw, y, { continued: true }).font('Helvetica-Bold').text(String(job.materials[m.key]));
            doc.y = y;
        });
        doc.y += 14;
    }

    // ---------- Legenda codurilor ----------
    section('Condition codes');
    doc.fillColor(GRAY).font('Helvetica').fontSize(8).text(
        CONDITION_CODES.map((c) => `${c.code} = ${c.label}`).join('   ·   ') + '   ·   PBO = Packed by Owner   ·   PBC = Packed by Carrier',
        L,
        doc.y,
        { width: W, lineGap: 2 }
    );

    // ---------- Pozele obiectelor ----------
    if (photos.length) {
        section(`Item photos (${photos.length})`);
        photoGrid(doc, { L, W, ensure }, photos);
    } else if (photoCount > 0) {
        section(`Item photos (${photoCount})`);
        doc.fillColor('#111827').font('Helvetica').fontSize(9).text(
            `The ${photoCount} photo${photoCount > 1 ? 's' : ''} taken at pickup ${photoCount > 1 ? 'are' : 'is'} kept online${url ? `: ${url}` : '.'}`,
            L,
            doc.y,
            { width: W, link: url || undefined }
        );
    }

    // ---------- Acord și semnături ----------
    section('Customer agreement at pickup');
    const agreed = job.signatures.pickup_customer?.agreement || agreement || PICKUP_AGREEMENT;
    doc.fillColor('#111827').font('Helvetica').fontSize(8.5).text(clean(agreed), L, doc.y, { width: W, lineGap: 2 });

    const boxH = 92;
    ensure(boxH * 2 + 60); // titlul secțiunii rămâne pe aceeași pagină cu semnăturile
    section('Signatures');
    const sigW = (W - 16) / 2;
    const sigBox = (kind, x, y) => {
        const s = job.signatures[kind];
        doc.roundedRect(x, y, sigW, boxH, 4).lineWidth(0.8).strokeColor(LINE).stroke();
        doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(8.5).text(SIGNATURE_LABELS[kind].toUpperCase(), x + 10, y + 8, { width: sigW - 20, characterSpacing: 0.4 });
        if (s && images[kind]) {
            try {
                doc.image(images[kind], x + 10, y + 22, { fit: [sigW - 20, 42], align: 'left' });
            } catch {
                // imagine coruptă: rămâne doar numele
            }
            doc.fillColor('#111827').font('Helvetica-Bold').fontSize(8.5).text(clean(s.name), x + 10, y + boxH - 22, { width: sigW - 20 });
            doc.fillColor(GRAY).font('Helvetica').fontSize(7.5).text(fmtDateTime(s.signedAt), x + 10, y + boxH - 11, { width: sigW - 20 });
        } else {
            doc.moveTo(x + 10, y + 62).lineTo(x + sigW - 10, y + 62).lineWidth(0.6).dash(2, { space: 2 }).strokeColor('#B8C1CC').stroke().undash();
            doc.fillColor('#9AA4B1').font('Helvetica').fontSize(8).text('Not signed yet', x + 10, y + 68, { width: sigW - 20 });
        }
    };
    ensure(boxH * 2 + 20);
    let y = doc.y;
    sigBox('pickup_customer', L, y);
    sigBox('pickup_carrier', L + sigW + 16, y);
    y += boxH + 10;
    sigBox('delivery_customer', L, y);
    sigBox('delivery_carrier', L + sigW + 16, y);
    doc.y = y + boxH;

    onlineBlock(doc, { L, W, ensure }, qr, url, 'Scan the code to see this inventory and download its PDF on your phone.');

    return finish();
}

/**
 * PDF-ul Bingo al unei etape: numerele stickerelor (cele verificate tăiate), confirmarea verificării,
 * stickerele lipsă, tabelul daunelor și cele două semnături (cine predă / cine primește).
 */
export async function buildBingoPdf(state, sigImages = {}, damagePhotos = [], { url } = {}) {
    const { job, stage } = state;
    const qr = await qrPng(url);
    const delivery = stage.kind === 'delivery';
    const { doc, L, W, ensure, section, finish } = openDoc(job, delivery ? 'Delivery Report' : `Bingo Verification · ${stage.label}`);

    const info = [
        ['Customer', job.customerName],
        ['Stage', stage.label],
        ['Status', stage.status === 'done' ? `Closed ${fmtDateTime(stage.completedAt)}` : stage.status === 'in_progress' ? 'In progress' : 'Not started'],
        ['Verified', `${state.checkedCount} of ${state.total} items`]
    ];
    const infoY = doc.y;
    const valueW = W - 84 - (qr ? 90 : 0);
    for (const [k, v] of info) {
        const y = doc.y;
        doc.fillColor(GRAY).font('Helvetica').fontSize(8.5).text(k, L, y, { width: 82 });
        doc.fillColor('#111827').font('Helvetica-Bold').fontSize(8.5).text(clean(v), L + 84, y, { width: valueW });
        doc.y = Math.max(doc.y, y + 11) + 3;
    }
    if (qr) {
        // Codul QR spre pagina clientului, lângă datele jobului
        doc.image(qr, L + W - 62, infoY - 4, { width: 62, link: url });
        doc.fillColor(GRAY).font('Helvetica').fontSize(7).text('Scan: report & feedback', L + W - 92, infoY + 60, { width: 92, align: 'right' });
        doc.y = Math.max(doc.y, infoY + 70);
    }

    // Rezultatul verificării
    doc.moveDown(0.6);
    const complete = state.missing.length === 0 && state.total > 0;
    const bannerY = doc.y;
    doc.roundedRect(L, bannerY, W, 30, 4).fill(complete ? '#E7F8F2' : '#FDECEA');
    doc.fillColor(complete ? '#0F7A5C' : '#B42318')
        .font('Helvetica-Bold')
        .fontSize(10.5)
        .text(
            complete ? `ALL ${state.total} ITEMS VERIFIED` : `${state.missing.length} OF ${state.total} ITEMS NOT VERIFIED`,
            L + 12,
            bannerY + 10,
            { width: W - 24 }
        );
    doc.y = bannerY + 30;
    if (!complete && state.missing.length) {
        doc.moveDown(0.4);
        doc.fillColor('#B42318').font('Helvetica').fontSize(8.5).text(`Missing stickers: ${state.missing.map((n) => `#${n}`).join(', ')}`, L, doc.y, { width: W });
    }

    // Tabla Bingo
    section('Stickers');
    const checked = new Set(state.checkedIds);
    const items = job.items.filter((i) => !i.voided);
    const cellW = 44;
    const cellH = 22;
    const gap = 4;
    const perRow = Math.floor((W + gap) / (cellW + gap));
    let rowY = doc.y;
    items.forEach((it, i) => {
        if (i % perRow === 0) {
            if (i) rowY += cellH + gap;
            doc.y = rowY;
            ensure(cellH + 4);
            rowY = doc.y;
        }
        const x = L + (i % perRow) * (cellW + gap);
        const y = rowY;
        const ok = checked.has(it.id);
        doc.roundedRect(x, y, cellW, cellH, 3).lineWidth(0.8).fillAndStroke(ok ? '#F1F5F9' : '#FFFFFF', ok ? '#CBD5E1' : '#E4362C');
        doc.fillColor(ok ? '#64748B' : '#B42318').font('Helvetica-Bold').fontSize(9).text(String(it.stickerNo), x, y + 7, { width: cellW, align: 'center', lineBreak: false });
        if (ok) doc.moveTo(x + 6, y + cellH - 5).lineTo(x + cellW - 6, y + 5).lineWidth(1.1).strokeColor('#0F7A5C').stroke();
    });
    doc.y = rowY;
    if (items.length) doc.y += cellH + 6;
    doc.fillColor(GRAY).font('Helvetica').fontSize(7.5).text('Crossed out = verified at this stage. Red = not verified.', L, doc.y + 2, { width: W });
    if (state.strangers?.length) {
        const list = state.strangers.map((x) => `#${x.stickerNo}${x.result === 'voided' ? ' (voided at pickup)' : ''}`).join(', ');
        doc.moveDown(0.4);
        doc.fillColor('#B42318').font('Helvetica-Bold').fontSize(8.5).text(`Scanned but not on the pickup inventory: ${list}`, L, doc.y, { width: W });
    }

    // Daune
    section(delivery ? 'Damage and missing items' : 'Damage report');
    if (!state.damages.length) doc.fillColor(GRAY).font('Helvetica').fontSize(9).text(delivery ? 'No damage or missing items reported.' : 'No damage reported at this stage.', L, doc.y);
    else {
        const photosOf = (id) => damagePhotos.filter((p) => p.damage_id === id);
        for (const d of state.damages) {
            doc.font('Helvetica').fontSize(8.5);
            const head = `${d.kind === 'missing' ? 'MISSING ' : ''}${d.stickerNo ? `#${d.stickerNo} ${d.itemName}` : 'General'}${d.source === 'customer' ? ' (customer)' : ''}`;
            const h = doc.heightOfString(clean(d.description), { width: W - 150 }) + 22;
            ensure(h + 4);
            const y = doc.y;
            doc.fillColor(d.kind === 'missing' ? '#B42318' : NAVY).font('Helvetica-Bold').fontSize(8.5).text(clean(head), L, y, { width: 140 });
            doc.fillColor('#111827').font('Helvetica').fontSize(8.5).text(clean(d.description), L + 150, y, { width: W - 150 });
            const pics = photosOf(d.id);
            const p = pics.length;
            doc.fillColor(GRAY).fontSize(7.5).text(`${clean(d.by)} · ${fmtDateTime(d.at)}${p ? ` · ${p} photo${p > 1 ? 's' : ''}` : ''}`, L + 150, doc.y + 2, { width: W - 150 });
            doc.y = Math.max(doc.y, y + h - 8) + 6;
            if (p) {
                // pozele daunei, sub descriere
                photoGrid(doc, { L: L + 150, W: W - 150, ensure }, pics.map((x) => ({ data: x.data })), { captionH: 0 });
                doc.y += 8;
            }
            doc.moveTo(L, doc.y - 3).lineTo(L + W, doc.y - 3).lineWidth(0.4).strokeColor(LINE).stroke();
        }
    }

    // Customer's Turn (doar la livrare)
    if (delivery && state.customerTurn) {
        const ct = state.customerTurn;
        section("Customer's turn");
        const yn = (v) => (v === null || v === undefined ? '—' : v ? 'Yes' : 'No');
        for (const [k, v] of [
            ['Was everything delivered?', yn(ct.allDelivered)],
            ['Any damage?', yn(ct.anyDamage)],
            ['Answered by', `${ct.customerName} · ${fmtDateTime(ct.signedAt)}`]
        ]) {
            const y = doc.y;
            doc.fillColor(GRAY).font('Helvetica').fontSize(8.5).text(k, L, y, { width: 150 });
            doc.fillColor('#111827').font('Helvetica-Bold').fontSize(8.5).text(clean(v), L + 150, y, { width: W - 150 });
            doc.y = Math.max(doc.y, y + 11) + 3;
        }
    }
    if (delivery && state.driverNotes) {
        section('Driver notes');
        doc.fillColor('#111827').font('Helvetica').fontSize(8.5).text(clean(state.driverNotes), L, doc.y, { width: W, lineGap: 2 });
    }

    // Semnături
    const labels = delivery
        ? { handed: 'Delivery – Carrier', received: 'Delivery – Customer' }
        : { handed: stage.handover.handed, received: stage.handover.received };
    const boxH = 92;
    ensure(boxH + (delivery ? 110 : 60));
    if (delivery && state.deliveryAgreement) {
        section('Customer confirmation at delivery');
        doc.fillColor('#111827').font('Helvetica').fontSize(8.5).text(state.deliveryAgreement, L, doc.y, { width: W, lineGap: 2 });
    }
    section('Signatures');
    const sigW = (W - 16) / 2;
    const y = doc.y;
    const box = (side, x) => {
        doc.roundedRect(x, y, sigW, boxH, 4).lineWidth(0.8).strokeColor(LINE).stroke();
        doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(8.5).text(labels[side].toUpperCase(), x + 10, y + 8, { width: sigW - 20, characterSpacing: 0.4 });
        const so = state.signoff;
        if (so && sigImages[side]) {
            try {
                doc.image(sigImages[side], x + 10, y + 22, { fit: [sigW - 20, 42], align: 'left' });
            } catch {
                // imagine coruptă: rămâne numele
            }
            doc.fillColor('#111827').font('Helvetica-Bold').fontSize(8.5).text(clean(side === 'handed' ? so.handedName : so.receivedName), x + 10, y + boxH - 22, { width: sigW - 20 });
            doc.fillColor(GRAY).font('Helvetica').fontSize(7.5).text(fmtDateTime(so.signedAt), x + 10, y + boxH - 11, { width: sigW - 20 });
        } else {
            doc.moveTo(x + 10, y + 62).lineTo(x + sigW - 10, y + 62).lineWidth(0.6).dash(2, { space: 2 }).strokeColor('#B8C1CC').stroke().undash();
            doc.fillColor('#9AA4B1').font('Helvetica').fontSize(8).text('Not signed yet', x + 10, y + 68, { width: sigW - 20 });
        }
    };
    box('handed', L);
    box('received', L + sigW + 16);
    doc.y = y + boxH;
    if (state.signoff?.missingCount) {
        doc.fillColor('#B42318').font('Helvetica').fontSize(8).text(`Closed with ${state.signoff.missingCount} item(s) not verified.`, L, doc.y + 6, { width: W });
    }

    return finish();
}
