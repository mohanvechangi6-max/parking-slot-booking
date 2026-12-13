import { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';

function QrParkingScanner({ onScan }) {
  const generatedId = useId();
  const readerId = `parking-qr-reader-${generatedId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [error, setError] = useState('');
  const onScanRef = useRef(onScan);

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    let active = true;
    let handled = false;
    let startComplete = false;
    let cleared = false;
    const scanner = new Html5Qrcode(readerId, { verbose: false });
    const clearScanner = () => {
      if (cleared) return;
      scanner.clear();
      cleared = true;
    };

    scanner.start(
      { facingMode: 'environment' },
      { fps: 10, qrbox: { width: 230, height: 230 } },
      (decodedText) => {
        if (handled) return;
        handled = true;
        scanner.stop()
          .then(() => {
            clearScanner();
            if (active) onScanRef.current(decodedText);
          })
          .catch((scanError) => {
            if (active) setError(scanError.message || 'Unable to stop the ticket scanner.');
          });
      },
      () => {},
    ).then(() => {
      startComplete = true;
      if (!active && scanner.isScanning) {
        return scanner.stop()
          .then(clearScanner)
          .catch((stopError) => console.error('Unable to stop the parking QR scanner:', stopError.message));
      }
      return undefined;
    }, (startError) => {
      startComplete = true;
      if (active) {
        setError(startError.message || 'Camera access is unavailable. Allow camera access and try again.');
      }
    });

    return () => {
      active = false;
      if (!startComplete) return;
      if (scanner.isScanning) {
        scanner.stop()
          .then(clearScanner)
          .catch((stopError) => console.error('Unable to stop the parking QR scanner:', stopError.message));
      } else {
        clearScanner();
      }
    };
  }, [readerId]);

  return (
    <div className="qr-scanner-panel">
      <div id={readerId} className="qr-scanner-reader" />
      {error && <p role="alert" className="admin-error">{error}</p>}
      <p className="qr-scanner-help">Scan the ParkBay QR ticket to record vehicle entry or exit.</p>
    </div>
  );
}

export default QrParkingScanner;
