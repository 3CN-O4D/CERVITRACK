'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { Html5Qrcode } from 'html5-qrcode';

interface BarcodeScannerProps {
  onScan: (code: string) => void;
  onClose: () => void;
}

export default function BarcodeScanner({ onScan, onClose }: BarcodeScannerProps) {
  const [error, setError] = useState('');
  const [scanning, setScanning] = useState(false);
  const readerRef = useRef<HTMLDivElement>(null);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const onScanRef = useRef(onScan);
  const onCloseRef = useRef(onClose);
  const decodedRef = useRef(false);
  const uniqueId = useId();

  useEffect(() => {
    onScanRef.current = onScan;
    onCloseRef.current = onClose;
  }, [onScan, onClose]);

  useEffect(() => {
    let mounted = true;
    const elementId = `barcode-qr-reader-${uniqueId.replace(/:/g, '')}`;

    async function startScanner() {
      try {
        const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import('html5-qrcode');
        if (!mounted || !readerRef.current) return;
        readerRef.current.id = elementId;
        decodedRef.current = false;

        const scanner = new Html5Qrcode(elementId, {
          verbose: false,
          formatsToSupport: [
            Html5QrcodeSupportedFormats.QR_CODE,
            Html5QrcodeSupportedFormats.AZTEC,
            Html5QrcodeSupportedFormats.CODABAR,
            Html5QrcodeSupportedFormats.CODE_128,
            Html5QrcodeSupportedFormats.CODE_39,
            Html5QrcodeSupportedFormats.CODE_93,
            Html5QrcodeSupportedFormats.DATA_MATRIX,
            Html5QrcodeSupportedFormats.MAXICODE,
            Html5QrcodeSupportedFormats.ITF,
            Html5QrcodeSupportedFormats.EAN_13,
            Html5QrcodeSupportedFormats.EAN_8,
            Html5QrcodeSupportedFormats.PDF_417,
            Html5QrcodeSupportedFormats.RSS_14,
            Html5QrcodeSupportedFormats.RSS_EXPANDED,
            Html5QrcodeSupportedFormats.UPC_A,
            Html5QrcodeSupportedFormats.UPC_E,
            Html5QrcodeSupportedFormats.UPC_EAN_EXTENSION,
          ],
        });
        scannerRef.current = scanner;

        const cameras = await Html5Qrcode.getCameras();
        if (!mounted) return;
        const camera = cameras.find(({ label }) => /back|rear|environment/i.test(label)) || cameras[0];
        if (!camera) throw new Error('No camera found. Connect a camera or enter the barcode manually.');

        await scanner.start(
          camera.id,
          {
            fps: 10,
            qrbox: (viewWidth: number, viewHeight: number) => {
              const width = Math.floor(viewWidth * 0.95);
              const height = Math.min(Math.floor(viewHeight * 0.45), 240);
              return { width, height };
            },
            disableFlip: false,
          },
          (decodedText) => {
            if (!mounted || decodedRef.current) return;
            decodedRef.current = true;
            setScanning(false);
            onScanRef.current(decodedText);
            onCloseRef.current();
          },
          () => {},
        );
        if (!mounted) {
          await scanner.stop();
          scanner.clear();
          return;
        }
        setScanning(true);
      } catch (err: unknown) {
        if (mounted) {
          const errorName = typeof err === 'object' && err !== null && 'name' in err ? String(err.name) : '';
          const errorDetails = err instanceof Error ? err.message : String(err);
          if (!window.isSecureContext) {
            setError('Camera scanning requires a secure connection (HTTPS). Enter the barcode manually or reopen this page over HTTPS.');
          } else if (errorName === 'NotAllowedError' || errorName === 'PermissionDeniedError' || errorDetails.includes('NotAllowedError')) {
            setError('Camera permission denied. Please allow camera access in your browser settings.');
          } else if (errorName === 'NotFoundError' || errorName === 'DevicesNotFoundError' || errorDetails.includes('NotFoundError')) {
            setError('No camera found. Please connect a camera or enter the barcode manually.');
          } else if (errorName === 'OverconstrainedError' || errorName === 'NotReadableError' || errorDetails.includes('OverconstrainedError') || errorDetails.includes('NotReadableError')) {
            setError('The camera could not be opened. Check that it is not being used by another app, then try again.');
          } else {
            setError(`Could not start camera: ${errorDetails}`);
          }
          setScanning(false);
        }
      }
    }

    startScanner();

    return () => {
      mounted = false;
      const scanner = scannerRef.current;
      scannerRef.current = null;
      if (scanner?.isScanning) {
        void scanner.stop()
          .then(() => scanner.clear())
          .catch((stopError: unknown) => {
            console.warn('Failed to stop barcode scanner cleanly', stopError);
          });
      }
    };
  }, [uniqueId]);

  return (
    <div className="relative">
      {error ? (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 text-center">
          <svg className="w-8 h-8 text-amber-500 mx-auto mb-2" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
          </svg>
          <p className="text-sm text-amber-700">{error}</p>
        </div>
      ) : (
        <>
          <div ref={readerRef} className="w-full rounded-lg overflow-hidden" />
          {!scanning && <p className="text-sm text-gray-500 text-center py-4">Starting camera…</p>}
          {scanning && (
            <div className="absolute bottom-2 left-0 right-0 text-center">
              <span className="bg-black/60 text-white text-xs px-3 py-1.5 rounded-full">Point camera at barcode</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}
