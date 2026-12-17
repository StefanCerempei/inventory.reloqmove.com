import React, { useEffect, useRef, useState } from 'react';

/**
 * Scanner QR cu camera din spate a telefonului. Citește codul din cadrele video (jsQR, încărcat doar la nevoie)
 * și trimite textul prin onCode. Un cod ținut în cadru se trimite o singură dată.
 */
const QrScanner = ({ onCode, onClose }) => {
    const videoRef = useRef(null);
    const canvasRef = useRef(null);
    const [error, setError] = useState('');
    const [ready, setReady] = useState(false);
    const trackRef = useRef(null);
    const [zoom, setZoom] = useState(null); // { min, max, value } dacă telefonul permite zoom
    const [torch, setTorch] = useState(null); // true / false dacă are lanternă
    const onCodeRef = useRef(onCode);
    onCodeRef.current = onCode;

    useEffect(() => {
        let stream = null;
        let stopped = false;
        let timer = null;
        const last = { text: '', at: 0 };

        const start = async () => {
            if (!navigator.mediaDevices?.getUserMedia) {
                setError('This browser cannot use the camera. Type the sticker numbers instead.');
                return;
            }
            try {
                // Detectorul nativ al telefonului (Android / Chrome) e mult mai rapid; altfel jsQR.
                let native = null;
                if ('BarcodeDetector' in window) {
                    try {
                        const formats = await window.BarcodeDetector.getSupportedFormats();
                        if (formats.includes('qr_code')) native = new window.BarcodeDetector({ formats: ['qr_code'] });
                    } catch {
                        native = null;
                    }
                }
                const [jsQR, media] = await Promise.all([
                    native ? null : import('jsqr').then((m) => m.default),
                    navigator.mediaDevices.getUserMedia({
                        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
                        audio: false
                    })
                ]);
                stream = media;
                if (stopped) return media.getTracks().forEach((t) => t.stop());
                // Focalizare continuă, unde camera o permite (ajută mult la stickere mici).
                const track = media.getVideoTracks()[0];
                try {
                    const caps = track.getCapabilities?.() || {};
                    if (caps.focusMode?.includes('continuous')) await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] });
                    trackRef.current = track;
                    if (caps.zoom && caps.zoom.max > caps.zoom.min) {
                        // Pornim puțin mărit (stickerele sunt mici), fără să depășim maximul camerei.
                        const start = Math.min(caps.zoom.max, Math.max(caps.zoom.min, 1.5));
                        await track.applyConstraints({ advanced: [{ zoom: start }] }).catch(() => {});
                        setZoom({ min: caps.zoom.min, max: caps.zoom.max, value: start });
                    }
                    if (caps.torch) setTorch(false);
                } catch {
                    /* camera fără control de focalizare */
                }
                const video = videoRef.current;
                video.srcObject = media;
                await video.play().catch(() => {});
                setReady(true);
                const canvas = canvasRef.current;
                const ctx = canvas.getContext('2d', { willReadFrequently: true });
                let frame = 0;
                const found = (text) => {
                    const now = Date.now();
                    // Un sticker ținut în fața camerei se trimite o singură dată;
                    // din nou doar după ce a lipsit din cadru 2,5 secunde.
                    const fresh = text !== last.text || now - last.at > 2500;
                    last.text = text;
                    last.at = now;
                    if (fresh) onCodeRef.current(text);
                };
                const tick = async () => {
                    if (stopped) return;
                    if (video.readyState >= 2 && video.videoWidth) {
                        try {
                            if (native) {
                                const codes = await native.detect(video);
                                if (codes[0]?.rawValue) found(codes[0].rawValue);
                            } else {
                                // Doar mijlocul imaginii (unde e rama), la rezoluție bună: mai rapid și mai sigur.
                                const vw = video.videoWidth;
                                const vh = video.videoHeight;
                                // Alternăm: mijlocul mare (sticker aproape) și mijlocul mic (sticker mic / departe).
                                frame += 1;
                                const side = Math.round(Math.min(vw, vh) * (frame % 2 ? 0.8 : 0.45));
                                const size = Math.min(side, 720);
                                canvas.width = size;
                                canvas.height = size;
                                ctx.drawImage(video, (vw - side) / 2, (vh - side) / 2, side, side, 0, 0, size, size);
                                const img = ctx.getImageData(0, 0, size, size);
                                const code = jsQR(img.data, size, size, { inversionAttempts: 'dontInvert' });
                                if (code?.data) found(code.data);
                            }
                        } catch {
                            /* cadru ratat: încercăm la următorul */
                        }
                    }
                    if (!stopped) timer = setTimeout(tick, native ? 90 : 60);
                };
                tick();
            } catch (e) {
                setError(
                    e?.name === 'NotAllowedError'
                        ? 'Camera access is blocked. Allow the camera for this site in the browser settings, or type the numbers.'
                        : 'The camera could not start. Type the sticker numbers instead.'
                );
            }
        };
        start();
        return () => {
            stopped = true;
            clearTimeout(timer);
            stream?.getTracks().forEach((t) => t.stop());
        };
    }, []);

    const setCameraZoom = async (value) => {
        try {
            await trackRef.current?.applyConstraints({ advanced: [{ zoom: value }] });
            setZoom((z) => ({ ...z, value }));
        } catch {
            /* zoom refuzat de cameră */
        }
    };
    const toggleTorch = async () => {
        try {
            await trackRef.current?.applyConstraints({ advanced: [{ torch: !torch }] });
            setTorch(!torch);
        } catch {
            setTorch(null);
        }
    };

    return (
        <div className="scanner">
            {error ? (
                <p className="form-error">{error}</p>
            ) : (
                <div className="scanner-view">
                    <video ref={videoRef} playsInline muted />
                    <span className="scanner-frame" aria-hidden="true" />
                    {!ready && <span className="scanner-wait">Starting camera…</span>}
                </div>
            )}
            <canvas ref={canvasRef} hidden />
            <div className="scanner-tools">
                {zoom && (
                    <button type="button" className="btn ghost small" onClick={() => setCameraZoom(zoom.value >= Math.min(zoom.max, 2.5) ? Math.max(zoom.min, 1) : Math.min(zoom.max, 2.5))}>
                        Zoom {zoom.value >= Math.min(zoom.max, 2.5) ? '1×' : `${Math.min(zoom.max, 2.5)}×`}
                    </button>
                )}
                {torch !== null && (
                    <button type="button" className={`btn small ${torch ? 'primary' : 'ghost'}`} aria-pressed={torch} onClick={toggleTorch}>
                        {torch ? 'Light on' : 'Light'}
                    </button>
                )}
                <button type="button" className="btn ghost small" onClick={onClose}>
                    Close camera
                </button>
            </div>
        </div>
    );
};

/** Numărul stickerului din textul QR: ultimul grup de cifre (ex. „RELOQ-L77-0123” → 123). */
export const stickerFromQr = (text) => {
    const m = String(text).match(/(\d+)\D*$/);
    return m ? Number(m[1]) : null;
};

/**
 * Fereastră de scanare a unui singur sticker (pentru adăugarea unui obiect).
 * Dacă nu merge camera, numărul tipărit pe sticker se poate scrie de mână.
 */
export const ScanSticker = ({ title = 'Scan sticker', onSticker, onClose }) => {
    const [typed, setTyped] = useState('');
    const [error, setError] = useState('');
    const doneRef = useRef(false);
    const use = (n) => {
        if (doneRef.current) return;
        if (!(n >= 1)) return setError('This QR code has no sticker number. Type the number instead.');
        doneRef.current = true;
        onSticker(n);
    };
    useEffect(() => {
        const onKey = (e) => e.key === 'Escape' && onClose();
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);
    return (
        <div className="sheet-backdrop scan-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
            <div className="sheet scan-sheet" role="dialog" aria-modal="true" aria-label={title}>
                <div className="sheet-head">
                    <h2>{title}</h2>
                    <button type="button" className="btn ghost small" onClick={onClose}>
                        Close
                    </button>
                </div>
                <div className="sheet-body">
                    <QrScanner onCode={(text) => use(stickerFromQr(text))} onClose={onClose} />
                    <form
                        className="check-form"
                        onSubmit={(e) => {
                            e.preventDefault();
                            use(Number(typed));
                        }}
                    >
                        <input type="number" inputMode="numeric" min="1" placeholder="Sticker #" value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Sticker number" />
                        <button type="submit" className="btn primary" disabled={!typed}>
                            Use
                        </button>
                    </form>
                    <p className="muted small">Camera not working? Type the number printed on the sticker.</p>
                    {error && <p className="form-error">{error}</p>}
                </div>
            </div>
        </div>
    );
};

export default QrScanner;
