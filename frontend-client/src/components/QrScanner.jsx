import React, { useEffect, useRef, useState } from 'react';

/**
 * Scanner QR cu camera din spate a telefonului. Citește codul din cadrele video (jsQR, încărcat doar la nevoie)
 * și trimite textul prin onCode. Același cod nu se trimite de două ori la rând în 2,5 secunde.
 */
const QrScanner = ({ onCode, onClose }) => {
    const videoRef = useRef(null);
    const canvasRef = useRef(null);
    const [error, setError] = useState('');
    const [ready, setReady] = useState(false);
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
                const [{ default: jsQR }, media] = await Promise.all([
                    import('jsqr'),
                    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false })
                ]);
                stream = media;
                if (stopped) return media.getTracks().forEach((t) => t.stop());
                const video = videoRef.current;
                video.srcObject = media;
                await video.play().catch(() => {});
                setReady(true);
                const canvas = canvasRef.current;
                const ctx = canvas.getContext('2d', { willReadFrequently: true });
                const tick = () => {
                    if (stopped) return;
                    if (video.readyState >= 2 && video.videoWidth) {
                        const scale = Math.min(1, 640 / video.videoWidth);
                        canvas.width = Math.round(video.videoWidth * scale);
                        canvas.height = Math.round(video.videoHeight * scale);
                        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
                        const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
                        if (code?.data) {
                            const now = Date.now();
                            if (code.data !== last.text || now - last.at > 2500) {
                                last.text = code.data;
                                last.at = now;
                                onCodeRef.current(code.data);
                            }
                        }
                    }
                    timer = setTimeout(tick, 160);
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
            <button type="button" className="btn ghost small" onClick={onClose}>
                Close camera
            </button>
        </div>
    );
};

/** Numărul stickerului din textul QR: ultimul grup de cifre (ex. „RELOQ-L77-0123” → 123). */
export const stickerFromQr = (text) => {
    const m = String(text).match(/(\d+)\D*$/);
    return m ? Number(m[1]) : null;
};

export default QrScanner;
