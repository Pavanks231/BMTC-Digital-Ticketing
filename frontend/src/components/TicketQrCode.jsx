import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { useLanguage } from '../context/LanguageContext.jsx';
import './TicketQrCode.css';

export default function TicketQrCode({ value, reference, caption = 'Show this code to the conductor.', purpose = 'ticket' }) {
  const { t } = useLanguage();
  const [qrImage, setQrImage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setQrImage('');
    setError('');
    QRCode.toDataURL(value, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 240,
      color: { dark: '#173f31', light: '#ffffff' },
    })
      .then((dataUrl) => { if (active) setQrImage(dataUrl); })
      .catch(() => { if (active) setError('Could not display this ticket QR code.'); });
    return () => { active = false; };
  }, [value]);

  return (
    <figure className="ticket-qr">
      {qrImage ? (
          <img
            src={qrImage}
            alt={t(
              purpose === 'bus'
                ? 'Static bus QR code {reference}'
                : purpose === 'student-pass'
                ? 'Student travel pass QR code'
                : purpose === 'commuter-pass'
                  ? 'Commuter travel pass QR code'
                  : 'Secure ticket QR code {reference}',
              { reference },
            )}
          />
      ) : (
        <span className="ticket-qr-placeholder" role={error ? 'alert' : 'status'}>{t(error || 'Preparing ticket QR…')}</span>
      )}
      {qrImage && <a href={qrImage} download={`bmtc-${purpose}-${reference || 'qr'}.png`}>{t('Download QR')}</a>}
      <figcaption>{t(caption)}</figcaption>
    </figure>
  );
}
