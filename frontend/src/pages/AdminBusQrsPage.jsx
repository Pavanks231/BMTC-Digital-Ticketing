import { PortalMenu } from '../components/PortalTools.jsx';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import QRCode from 'qrcode';
import { useLanguage } from '../context/LanguageContext.jsx';
import api from '../services/api.js';
import './AdminBusQrsPage.css';

export default function AdminBusQrsPage() {
  const { t } = useLanguage();
  const [buses, setBuses] = useState([]);
  const [images, setImages] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api.get('/admin/bus-qrs')
      .then(async ({ data }) => {
        const entries = await Promise.all(data.buses.map(async bus => [
          bus.registrationNumber,
          await QRCode.toDataURL(bus.qrValue, { width: 220, margin: 2, errorCorrectionLevel: 'Q' }),
        ]));
        if (active) { setBuses(data.buses); setImages(Object.fromEntries(entries)); }
      })
      .catch(requestError => {
        if (active) setError(requestError.response?.data?.message || 'Could not load bus QR codes.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  return (
    <section className="admin-page page-width">
    <PortalMenu role="admin"/>
      <Link className="back-link" to="/admin">← {t('Back to admin')}</Link>
      <header className="admin-qr-heading">
        <p className="eyebrow">{t('ADMIN PORTAL')}</p>
        <h1>{t('Permanent bus QR codes')}</h1>
        <p>{t('Each QR identifies one bus. Keep its QR when the bus route changes.')}</p>
      </header>
      {error && <p className="admin-error" role="alert">{t(error)}</p>}
      {loading && <p className="morph-loading" role="status">{t('Loading bus QR codes…')}</p>}
      {!loading && !error && buses.length === 0 && <p>{t('No buses have been added yet.')}</p>}
      <div className="admin-qr-grid">
        {buses.map(bus => (
          <article className="admin-qr-card" key={bus.registrationNumber}>
            <h2>{bus.registrationNumber}</h2>
            {images[bus.registrationNumber] && <img src={images[bus.registrationNumber]} alt={t('Static bus QR code {reference}', { reference: bus.registrationNumber })} />}
            {images[bus.registrationNumber] && <a className="button button-primary" href={images[bus.registrationNumber]} download={`${bus.registrationNumber}-bus-qr.png`}>{t('Download bus QR')}</a>}
          </article>
        ))}
      </div>
    </section>
  );
}
