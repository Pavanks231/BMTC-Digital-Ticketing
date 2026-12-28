import { Camera } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import {
  Html5Qrcode,
  Html5QrcodeScannerState,
  Html5QrcodeSupportedFormats,
} from 'html5-qrcode';
import { parseStaticBusQrValue } from '../services/busQr.js';
import { useLanguage } from '../context/LanguageContext.jsx';
import './BusQrScanner.css';

export default function BusQrScanner({ onBusScanned }) {
  const { t } = useLanguage();
  const readerId = `bus-qr-reader-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const scannerRef = useRef(null);
  const scanHandledRef = useRef(false);
  const [cameraState, setCameraState] = useState('stopped');
  const [cameraError, setCameraError] = useState('');

  useEffect(() => () => {
    const scanner = scannerRef.current;
    if (!scanner) return;
    const state = scanner.getState();
    if (state === Html5QrcodeScannerState.SCANNING || state === Html5QrcodeScannerState.PAUSED) {
      scanner.stop().then(() => scanner.clear()).catch(() => {});
    }
  }, []);

  async function disposeScanner(scanner) {
    try {
      const state = scanner.getState();
      if (state === Html5QrcodeScannerState.SCANNING || state === Html5QrcodeScannerState.PAUSED) {
        await scanner.stop();
      }
    } catch {
      // The scanner can already be stopped after a decode callback.
    }
    try { scanner.clear(); } catch { /* The view may already have been cleared. */ }
    if (scannerRef.current === scanner) scannerRef.current = null;
    setCameraState('stopped');
  }

  async function handleDecodedValue(decodedValue, scanner) {
    if (scanHandledRef.current) return;
    scanHandledRef.current = true;
    setCameraState('checking');
    const registrationNumber = parseStaticBusQrValue(decodedValue);
    await disposeScanner(scanner);

    if (!registrationNumber) {
      setCameraError(t('This QR code is not a recognized BMTC bus identifier. Scan the static code shown on the bus.'));
      return;
    }
    setCameraError('');
    onBusScanned(registrationNumber);
  }

  async function startCamera() {
    if (scannerRef.current) return;
    setCameraError('');
    scanHandledRef.current = false;
    setCameraState('starting');

    const scanner = new Html5Qrcode(readerId, {
      formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
      verbose: false,
    });
    scannerRef.current = scanner;

    try {
      await scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 250, height: 250 }, aspectRatio: 1 },
        (decodedValue) => handleDecodedValue(decodedValue, scanner),
        () => {},
      );
      if (!scanHandledRef.current) setCameraState('scanning');
    } catch (error) {
      await disposeScanner(scanner);
      const errorName = error?.name || '';
      setCameraError(t(errorName === 'NotAllowedError'
        ? 'Camera access was blocked. Allow camera access for this local site and try again.'
        : 'Could not start the camera. Check that a camera is available and try again.'));
    }
  }

  async function stopCamera() {
    const scanner = scannerRef.current;
    if (scanner) await disposeScanner(scanner);
  }

  return (
    <div className="bus-qr-scanner">
      <div className={`qr-camera-view ${cameraState === 'stopped' ? 'hidden' : ''}`} id={readerId} />
      <div className="scanner-controls">
        {cameraState === 'stopped' ? (
          <button className="button button-primary scanner-button" type="button" onClick={startCamera}>
            {t('Start camera scan')} <Camera size={20} aria-hidden="true"/>
          </button>
        ) : (
          <button className="button button-secondary scanner-button" type="button" onClick={stopCamera} disabled={cameraState === 'checking'}>
            {cameraState === 'starting' ? t('Starting camera…') : cameraState === 'checking' ? t('Checking bus…') : t('Stop camera')}
          </button>
        )}
        <span className="scanner-state" role="status">
          {cameraState === 'scanning' ? t('Point the camera at the bus QR code.') : ''}
        </span>
      </div>
      {cameraError && <p className="auth-message error scanner-error" role="alert">{t(cameraError)}</p>}
    </div>
  );
}

