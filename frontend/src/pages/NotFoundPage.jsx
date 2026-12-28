import { Link } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext.jsx';

export default function NotFoundPage() {
  const { t } = useLanguage();

  return (
    <section className="portal-page page-width">
      <div className="portal-card not-found-card">
        <p className="eyebrow">404 · {t('PAGE NOT FOUND')}</p>
        <h1>{t('Looks like this')}<br /><span>{t('bus has moved.')}</span></h1>
        <p className="portal-description">{t('That address does not match a page in this demo.')}</p>
        <Link className="button button-primary" to="/">{t('Return home')} <span aria-hidden="true">→</span></Link>
      </div>
    </section>
  );
}
