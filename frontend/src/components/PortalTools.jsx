import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { House, Ticket, ScanQrCode, Route, UserRound, MapPin, Bus, IdCard, History, ShieldCheck, ChevronRight, ArrowUpRight, LogOut, Globe, QrCode } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.jsx';

const home = ['', House, 'Home', 'ಮುಖಪುಟ'];
const profile = ['/profile', UserRound, 'Profile', 'ಪ್ರೊಫೈಲ್'];
const scan = ['/scan', ScanQrCode, 'Scan QR', 'ಸ್ಕ್ಯಾನ್'];
const tabs = {
  passenger: [home, ['/tickets', Ticket, 'Tickets', 'ಟಿಕೆಟ್‌ಗಳು'], scan, ['/routes', Route, 'Routes', 'ಮಾರ್ಗಗಳು'], profile],
  conductor: [home, ['/stops', MapPin, 'Stops', 'ನಿಲ್ದಾಣ'], scan, ['/route', Route, 'Route', 'ಮಾರ್ಗ'], profile],
  admin: [home, ['#conductors', IdCard, 'Staff', 'ಸಿಬ್ಬಂದಿ'], ['/bus-qrs', QrCode, 'Bus QR', 'ಬಸ್ QR'], ['#routes', Route, 'Routes', 'ಮಾರ್ಗಗಳು'], ['#buses', Bus, 'Buses', 'ಬಸ್‌ಗಳು']],
};

export function PortalMenu({ role }) {
  const { language, t } = useLanguage();
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (hash && role !== 'admin') document.getElementById(hash.slice(1))?.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [pathname, hash, role]);
  return <nav className="bottom-nav" aria-label={t('Main navigation')}>
    {tabs[role].map(([path, Icon, en, kn]) => {
      const to = '/' + role + path;
      return <Link key={to} to={to} aria-current={pathname + hash === to ? 'page' : undefined}
        onClick={() => role !== 'admin' && path.startsWith('#') && document.getElementById(path.slice(1))?.scrollIntoView()}>
        <span><Icon size={22} aria-hidden="true"/></span>{language === 'kn' ? kn : en}
      </Link>;
    })}
  </nav>;
}

export function Profile({ role, account, trip, signOut, tickets, passes, pass }) {
  const { language, setLanguage, t } = useLanguage();
  const label = (en, kn) => language === 'kn' ? kn : en;
  const passenger = role === 'passenger';
  const student = passenger && account.hasValidStudentPass;
  const verified = key => t(account.verifiedConcessions?.includes(key) ? 'Verified' : 'Not verified');
  const stats = [
    [Bus, tickets?.filter(x => x.status === 'used').length, label('Trips','ಪ್ರಯಾಣಗಳು')],
    [Ticket, tickets?.filter(x => x.status === 'valid').length, label('Active tickets','ಸಕ್ರಿಯ ಟಿಕೆಟ್‌ಗಳು')],
    [IdCard, passes?.length, label('Travel passes','ಪ್ರಯಾಣ ಪಾಸ್‌ಗಳು')],
    [History, tickets?.length, label('Total tickets','ಒಟ್ಟು ಟಿಕೆಟ್‌ಗಳು')],
  ];
  return <section className="rider">
    <PortalMenu role={role}/>
    <h1>{t('My profile')}</h1>
    <div className="rider-grid">
      <div>
        <article className="identity">
          <strong aria-hidden="true">{account.fullName.trim().split(/\s+/).slice(0,2).map(word=>word[0]).join('').toUpperCase()}</strong>
          <div><h2>{account.fullName}</h2>{account.id && <small>BMTC-{account.id}</small>}
          <div>{student ? t('Student pass') + ' · ✓ ' + t('Verified') : t(passenger ? 'Passenger' : 'Conductor')}</div></div>
        </article>
        <article className="ride-card">
          <Bus className="ride-card-bus" aria-hidden="true" strokeWidth={1.25}/>
          <h2>{passenger ? t(student ? 'Student pass' : 'Commuter and senior passes') : t('Assigned bus')}</h2>
          {student && pass ? <><b>{pass.routeCode} · {t(pass.direction)}</b><small>{t('Valid until {date}', {date:new Date(pass.validUntil).toLocaleDateString(language==='kn'?'kn-IN':'en-IN')})}</small></> :
          !passenger && <b>{trip?.busRegistrationNumber || t('No bus assigned')}<br/>{trip && trip.routeCode + ' · ' + t(trip.direction)}</b>}
          <Link to={passenger ? student ? '/passenger/student-pass' : '/passenger/passes' : '/conductor/route'}>
            {passenger ? label('View passes','ಪಾಸ್ ನೋಡಿ') : t('Route and direction')} <ArrowUpRight size={16}/>
          </Link>
        </article>
        {passenger && <><h3>{label('Travel summary','ಪ್ರಯಾಣದ ಸಾರಾಂಶ')}</h3><div className="ride-stats">
          {stats.map(([Icon,value,name])=><article key={name}><Icon aria-hidden="true"/><div><b>{value ?? '—'}</b><small>{name}</small></div></article>)}
        </div></>}
      </div>
      <div><h3>{label('Account','ಖಾತೆ')}</h3>
        <div className="ride-settings">
          <details open><summary><UserRound/>{label('Personal information','ವೈಯಕ್ತಿಕ ಮಾಹಿತಿ')}</summary>
            <p>{t('Email address')} · {account.email || '—'}</p>
            {passenger && <><p>{t('Senior citizen')} · {verified('senior_citizen')}</p><p>{t('Shakti free ticket')} · {verified('shakti')}</p></>}
          </details>
          <Link to={passenger ? '/passenger/tickets' : '/conductor/history'}><History/>{t(passenger ? 'My tickets and receipts' : 'Verification history')}<ChevronRight/></Link>
          <button onClick={()=>setLanguage(language==='kn'?'en':'kn')}><Globe/>English / ಕನ್ನಡ<ChevronRight/></button>
          <Link to="/privacy"><ShieldCheck/>{label('Privacy policy','ಗೌಪ್ಯತಾ ನೀತಿ')}<ChevronRight/></Link>
          <button onClick={signOut}><LogOut/>{t('Sign out')}</button>
        </div>
      </div>
    </div>
  </section>;
}


