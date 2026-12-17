// Pozele și semnăturile: verificăm conținutul real al fișierului (primii octeți), nu ce declară browserul.
import express from 'express';

export const MAX_ITEM_PHOTOS = 3;
const MAX_PHOTO_BYTES = 3 * 1024 * 1024; // pozele sunt comprimate în browser (~200–600 KB)

export function detectImage(buf) {
    if (!buf || buf.length < 12) return null;
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
    if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
    if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
    return null;
}

/** Corpul cererii de încărcare: poza ca octeți (Content-Type: image/…). */
export const rawImageBody = express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: MAX_PHOTO_BYTES });

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

/** Semnătura trimisă ca „data:image/png;base64,…”: un PNG real, între 200 B și 500 KB. */
export function parseSignature(dataUrl) {
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
    if (!m) return null;
    const buf = Buffer.from(m[1], 'base64');
    if (buf.length < 200 || buf.length > 500 * 1024 || !buf.subarray(0, 4).equals(PNG_MAGIC)) return null;
    return buf;
}
