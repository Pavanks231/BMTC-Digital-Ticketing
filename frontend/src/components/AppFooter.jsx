import { Link } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext.jsx';

export default function AppFooter() {
  const { t } = useLanguage();

  return (
    <footer className="site-footer">
      <div className="footer-inner">
        <Link className="footer-brand" to="/">BMTC <span>{t('Digital ticketing')}</span></Link>
        <p>{t('Designed to make every Bengaluru bus ride a little simpler.')}</p>
        <span className="footer-note">{t('College mini project · Demo experience')}</span>
      </div>
    </footer>
  );
}
