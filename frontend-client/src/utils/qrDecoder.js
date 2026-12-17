// Cititorul QR ZXing (WebAssembly): mult mai rapid și mai sigur decât jsQR, mai ales pe iPhone,
// unde Safari nu are detector nativ. Fișierul .wasm e servit de pe site (fără CDN).
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

let loading = null;

/** Încarcă cititorul o singură dată; întoarce o funcție imageData → text | null. */
export function loadZxing() {
    if (!loading) {
        loading = import('zxing-wasm/reader').then(async (m) => {
            await m.prepareZXingModule({
                overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) },
                fireImmediately: true
            });
            const options = { formats: ['QRCode'], tryHarder: true, maxNumberOfSymbols: 1 };
            return async (imageData) => {
                const results = await m.readBarcodes(imageData, options);
                return results.find((r) => r.isValid && r.text)?.text || null;
            };
        });
        loading.catch(() => {
            loading = null;
        });
    }
    return loading;
}
