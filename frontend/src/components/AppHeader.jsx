import { Link, NavLink, useLocation } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext.jsx';

export default function AppHeader() {
  const { language, setLanguage, t } = useLanguage();
  const { pathname } = useLocation();
  const isGateway = pathname === '/';
  const isPassengerPortal = pathname.startsWith('/passenger');
  const isConductorPortal = pathname.startsWith('/conductor');
  const isAdminPortal = pathname.startsWith('/admin');

  return (
    <header className="site-header">
      <div className="header-inner">
        <Link className="brand" to="/" aria-label={t('BMTC Digital Ticketing home')}>
          <span className="brand-mark" aria-hidden="true">B</span>
          <span className="brand-copy">
            <strong>BMTC</strong>
            <span>{t('Digital Ticketing')}</span>
          </span>
        </Link>

        {!isGateway && !isPassengerPortal && !isConductorPortal && !isAdminPortal && (
          <nav className="main-nav" aria-label={t('Main navigation')}>
            <NavLink to="/">{t('Home')}</NavLink>
            <NavLink to="/routes">{t('Routes')}</NavLink>
            <NavLink to="/passenger">{t('Passengers')}</NavLink>
            <NavLink to="/conductor">{t('Conductors')}</NavLink>
          </nav>
        )}

        <div className="header-actions">
          <button
            className="header-language"
            type="button"
            aria-label={language === 'en' ? 'Switch language to Kannada' : 'Switch language to English'}
            aria-pressed={language === 'kn'}
            onClick={() => setLanguage(language === 'en' ? 'kn' : 'en')}
          >
            <span className={language === 'en' ? 'selected' : ''}>English</span>
            <span className="language-divider" aria-hidden="true">/</span>
            <span className={language === 'kn' ? 'selected' : ''}>ಕನ್ನಡ</span>
          </button>
          {!isGateway && !isPassengerPortal && !isConductorPortal && !isAdminPortal && <Link className="header-cta" to="/passenger">{t('Get started')} <span aria-hidden="true">↗</span></Link>}
        </div>
      </div>
    </header>
  );
}
