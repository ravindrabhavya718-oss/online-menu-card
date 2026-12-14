import { useEffect, useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';

interface TableQrScannerProps {
  onClose: () => void;
  onDetected: (value: string) => boolean;
  onManualFallback: () => void;
}

function getCameraErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
      return 'Camera access was denied. Allow camera access in your browser settings, or enter the token manually.';
    }
    if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
      return 'No camera was found on this device. Enter the token manually instead.';
    }
    if (error.name === 'NotReadableError' || error.name === 'TrackStartError') {
      return 'The camera is unavailable or being used by another app. Close other camera apps and try again.';
    }
  }
  return 'The camera could not be started. Check browser permissions and try again, or enter the token manually.';
}

export function TableQrScanner({ onClose, onDetected, onManualFallback }: TableQrScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const lastScannedRef = useRef<string | null>(null);
  const [starting, setStarting] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let stopScanning: (() => void) | undefined;

    const startScanner = async () => {
      if (!window.isSecureContext) {
        setError('Camera scanning requires a secure HTTPS connection. Enter the token manually instead.');
        setStarting(false);
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Camera scanning is not supported by this browser. Enter the token manually instead.');
        setStarting(false);
        return;
      }

      try {
        const { BrowserQRCodeReader } = await import('@zxing/browser');
        if (cancelled || !videoRef.current) return;

        const reader = new BrowserQRCodeReader();
        const controls = await reader.decodeFromConstraints(
          { audio: false, video: { facingMode: { ideal: 'environment' } } },
          videoRef.current,
          (result) => {
            if (!result) return;
            const scannedValue = result.getText();
            if (lastScannedRef.current === scannedValue) return;
            lastScannedRef.current = scannedValue;
            if (!onDetected(scannedValue)) {
              setError('That QR code does not contain a valid table link. Scan a restaurant table QR code.');
            }
          }
        );
        stopScanning = () => controls.stop();
        if (cancelled) controls.stop();
      } catch (scannerError) {
        if (!cancelled) setError(getCameraErrorMessage(scannerError));
      } finally {
        if (!cancelled) setStarting(false);
      }
    };

    void startScanner();
    return () => {
      cancelled = true;
      stopScanning?.();
    };
  }, [onDetected]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="table-qr-scanner-title"
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-[#C9A45C]/40 bg-[#1D1D21] text-[#FAF7F2] shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#C9A45C]/20 p-5">
          <div>
            <h2 id="table-qr-scanner-title" className="font-display text-xl font-semibold">
              Scan Table QR
            </h2>
            <p className="mt-1 text-sm text-[#D7D0C4]">Hold the table QR code inside the camera frame.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close camera scanner"
            className="rounded-full p-2 text-[#D7D0C4] transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5">
          <div className="relative overflow-hidden rounded-xl border border-[#C9A45C]/35 bg-black">
            <video ref={videoRef} className="aspect-video w-full object-cover" muted playsInline />
            {starting ? (
              <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-sm text-[#E6C98B]">
                <Camera className="mr-2 h-4 w-4" aria-hidden="true" />
                Starting camera…
              </div>
            ) : null}
          </div>
          <div aria-live="polite">
            {error ? (
              <p className="mt-4 rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-sm leading-relaxed text-amber-100">
                {error}
              </p>
            ) : (
              <p className="mt-3 text-center text-xs text-[#AFA89D]">
                Camera access stays on this device and is used only to read the QR code.
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onManualFallback}
            className="mt-4 min-h-11 w-full rounded-xl border border-[#C9A45C]/35 px-4 text-sm font-medium text-[#E6C98B] transition hover:bg-[#C9A45C]/10"
          >
            Enter token manually instead
          </button>
        </div>
      </section>
    </div>
  );
}
