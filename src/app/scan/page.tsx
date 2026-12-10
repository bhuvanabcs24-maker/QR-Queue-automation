'use client';

import { useCallback, useEffect, useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { QrCode, AlertCircle, ArrowLeft, CheckCircle } from 'lucide-react';

function extractLocationId(scannedData: string): string | null {
  const text = scannedData.trim();

  if (/^[a-zA-Z0-9_-]+$/.test(text)) return text;
  if (!/^(https?:\/\/|\/location\/)/i.test(text)) return null;
  try {
    const { pathname } = new URL(text, window.location.origin);
    return /^\/(?:location\/)?([a-zA-Z0-9_-]+)\/?$/.exec(pathname)?.[1] ?? null;
  } catch {
    return null;
  }
}

export default function ScanPage() {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scannedResult, setScannedResult] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');
  const [feedback, setFeedback] = useState('');
  const [attempt, setAttempt] = useState(0);
  const streamRef = useRef<MediaStream | null>(null);
  const hasNavigatedRef = useRef(false);

  const openVenue = useCallback((value: string) => {
    if (hasNavigatedRef.current) return;
    const id = extractLocationId(value);
    if (!id) {
      setFeedback('Use a clinic QR code, venue link, or clinic ID.');
      return;
    }
    hasNavigatedRef.current = true;
    streamRef.current?.getTracks().forEach(track => track.stop());
    setScannedResult(id);
    router.push(`/location/${id}`);
  }, [router]);

  useEffect(() => {
    let cancelled = false;
    let frame = 0;
    let previousScan = -Infinity;
    let centerOnly = true;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    let ctx: CanvasRenderingContext2D;
    let decode: typeof import('jsqr').default;

    const scan = (now: number) => {
      if (cancelled || hasNavigatedRef.current) return;
      const { videoWidth: w, videoHeight: h } = video;
      if (video.readyState >= video.HAVE_CURRENT_DATA && w && h && now - previousScan >= 140) {
        previousScan = now;
        const side = Math.min(w, h);
        const width = centerOnly ? side : w;
        const height = centerOnly ? side : h;
        centerOnly = !centerOnly;
        const scale = Math.min(1, 960 / Math.max(width, height));
        const dw = Math.max(1, Math.round(width * scale));
        const dh = Math.max(1, Math.round(height * scale));
        if (canvas.width !== dw) canvas.width = dw;
        if (canvas.height !== dh) canvas.height = dh;
        try {
          ctx.drawImage(video, (w - width) / 2, (h - height) / 2, width, height, 0, 0, dw, dh);
          const pixels = ctx.getImageData(0, 0, dw, dh);
          const code = decode(pixels.data, dw, dh, { inversionAttempts: 'attemptBoth' });
          if (code) openVenue(code.data);
        } catch {
          streamRef.current?.getTracks().forEach(track => track.stop());
          setCameraError('The browser could not read the camera image. Retry or enter the clinic ID below.');
          return;
        }
      }
      if (!hasNavigatedRef.current) frame = requestAnimationFrame(scan);
    };

    const start = async () => {
      setCameraError(null);
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Open this page over HTTPS to use the camera, or enter the clinic ID below.');
        }
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) throw new Error('Camera scanning is unavailable. Enter the clinic ID below.');
        ctx = context;
        decode = (await import('jsqr')).default;
        if (cancelled || hasNavigatedRef.current) return;
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        if (cancelled || hasNavigatedRef.current) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        streamRef.current = stream;
        video.srcObject = stream;
        await video.play();
        if (!cancelled && !hasNavigatedRef.current) frame = requestAnimationFrame(scan);
      } catch (err) {
        if (cancelled || hasNavigatedRef.current) return;
        streamRef.current?.getTracks().forEach(track => track.stop());
        setCameraError(err instanceof Error && err.name === 'NotAllowedError'
          ? 'Allow camera access in your browser settings, then retry.'
          : err instanceof Error ? err.message : 'Camera unavailable. Retry or enter the clinic ID below.');
      }
    };
    void start();
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      streamRef.current?.getTracks().forEach(track => track.stop());
      streamRef.current = null;
      video.srcObject = null;
    };
  }, [attempt, openVenue]);

  const handleManualSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    openVenue(manualCode);
  };

  return (
    <>
      {/* Header */}
      <header className="app-header glass" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px' }}>
        <Link href="/" className="btn btn-secondary" style={{ width: 'auto', padding: '8px 12px', fontSize: '0.85rem' }}>
          <ArrowLeft size={16} /> Back
        </Link>
        <span className="badge badge-success">Scan QR</span>
      </header>

      {/* Main Content */}
      <div className="app-content scanner-page" style={{ display: 'flex', flexDirection: 'column', gap: '16px', padding: '16px' }}>
        <div style={{ textAlign: 'center' }}>
          <h2 style={{ fontSize: '1.25rem', fontWeight: 800, marginBottom: '4px' }}>Scan your clinic code</h2>
          <p style={{ color: 'var(--text-secondary, #516672)', fontSize: '0.85rem' }}>
            Position the clinic QR code inside the frame to open the check-in page.
          </p>
        </div>

        {/* Camera Viewfinder Box */}
        <div
          style={{
            position: 'relative',
            width: '100%',
            aspectRatio: '1',
            maxHeight: '380px',
            borderRadius: '20px',
            overflow: 'hidden',
            background: '#000',
            margin: '0 auto',
          }}
        >
          <video
            ref={videoRef}
            playsInline
            autoPlay
            muted
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
          <canvas ref={canvasRef} style={{ display: 'none' }} />

          {/* Single Clean Target Box Overlay */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'none',
            }}
          >
            <div
              style={{
                position: 'relative',
                width: '220px',
                height: '220px',
                boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.55)',
                borderRadius: '16px',
              }}
            >
              {/* 4 Corners */}
              <div style={{ position: 'absolute', top: -2, left: -2, width: 28, height: 28, borderTop: '4px solid #08776b', borderLeft: '4px solid #08776b', borderTopLeftRadius: 12 }} />
              <div style={{ position: 'absolute', top: -2, right: -2, width: 28, height: 28, borderTop: '4px solid #08776b', borderRight: '4px solid #08776b', borderTopRightRadius: 12 }} />
              <div style={{ position: 'absolute', bottom: -2, left: -2, width: 28, height: 28, borderBottom: '4px solid #08776b', borderLeft: '4px solid #08776b', borderBottomLeftRadius: 12 }} />
              <div style={{ position: 'absolute', bottom: -2, right: -2, width: 28, height: 28, borderBottom: '4px solid #08776b', borderRight: '4px solid #08776b', borderBottomRightRadius: 12 }} />
            </div>
          </div>

          {/* Success / Detection Indicator */}
          {scannedResult && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                padding: '24px',
                textAlign: 'center',
                color: '#fff',
                background: 'rgba(16, 185, 129, 0.95)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '12px',
                zIndex: 20,
              }}
            >
              <CheckCircle size={48} />
              <p style={{ fontSize: '1.1rem', fontWeight: 800 }}>QR Code Detected!</p>
              <p style={{ fontSize: '0.85rem', opacity: 0.9 }}>{scannedResult}</p>
            </div>
          )}

          {cameraError && !scannedResult && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                padding: '24px',
                textAlign: 'center',
                color: '#fff',
                background: 'rgba(15, 23, 42, 0.95)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '12px',
                zIndex: 20,
              }}
            >
              <AlertCircle size={36} />
              <p style={{ fontSize: '0.85rem', lineHeight: '1.4' }}>{cameraError}</p>
              <button className="btn btn-secondary" onClick={() => setAttempt(value => value + 1)}>Retry camera</button>
            </div>
          )}
        </div>

        {feedback && <p role="status">{feedback}</p>}
        <div className="card glass" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <h3 style={{ fontSize: '0.9rem', fontWeight: '700' }}>Can&apos;t scan the code?</h3>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary, #516672)' }}>
            Paste the venue link or enter the clinic ID shown at the bottom of the QR code printout.
          </p>

          <form onSubmit={handleManualSubmit} style={{ display: 'flex', gap: '8px' }}>
            <input
              type="text"
              placeholder="e.g. mock-clinic-a"
              className="input-field"
              style={{
                flex: 1,
                padding: '10px 14px',
                fontSize: '0.9rem',
                background: '#f4f7f6',
                border: '1px solid var(--border-color)',
                borderRadius: '8px',
                color: 'var(--text-primary)',
                outline: 'none',
              }}
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
            />
            <button
              type="submit"
              className="btn btn-primary"
              style={{ width: 'auto', padding: '10px 18px', fontSize: '0.9rem' }}
            >
              Go
            </button>
          </form>
        </div>
      </div>
    </>
  );
}
