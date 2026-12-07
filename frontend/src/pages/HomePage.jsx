import { Link } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext.jsx';

const steps = [
  { number: '01', title: 'Find your bus', text: 'Scan the bus QR code to start your journey.' },
  { number: '02', title: 'Choose your stop', text: 'Select where you are heading and who is travelling.' },
  { number: '03', title: 'Ride with your ticket', text: 'Show your ticket QR code to the conductor.' },
];

export default function HomePage() {
  const { t } = useLanguage();

  return (
    <>
      <section className="hero page-width">
        <div className="hero-copy">
          <p className="eyebrow"><span className="eyebrow-dot" /> {t('DIGITAL TICKETING FOR BENGALURU')}</p>
          <h1>{t('Your bus ride,')}<br /><span>{t('one QR away.')}</span></h1>
          <p className="hero-description">
            {t('Plan your trip, see your fare, and keep your ticket on your phone. A smoother ride starts before you board.')}
          </p>
          <div className="hero-actions">
            <Link className="button button-primary" to="/passenger">{t('I’m a passenger')} <span aria-hidden="true">↗</span></Link>
            <Link className="button button-secondary" to="/conductor">{t('Conductor sign in')} <span aria-hidden="true">→</span></Link>
          </div>
          <div className="hero-trust">
            <span className="trust-icon" aria-hidden="true">✓</span>
            <span>{t('Simple to use')} <i /> {t('Secure QR tickets')} <i /> {t('Built for bus travel')}</span>
          </div>
        </div>

        <div className="hero-art" role="img" aria-label={t('Illustration of a sample digital bus ticket')}>
          <div className="art-orbit orbit-one" />
          <div className="art-orbit orbit-two" />
          <div className="ticket-card">
            <div className="ticket-topline"><span className="ticket-kicker">{t('SAMPLE TICKET PREVIEW')}</span><span className="ticket-live"><i /> {t('DEMO')}</span></div>
            <div className="ticket-route">
              <div className="route-stop"><span className="stop-dot stop-start" /><span><small>{t('BOARDING')}</small><strong>{t('Your bus stop')}</strong></span></div>
              <div className="route-line"><span>{t('BUS JOURNEY')}</span></div>
              <div className="route-stop"><span className="stop-dot stop-end" /><span><small>{t('DESTINATION')}</small><strong>{t('Choose a stop')}</strong></span></div>
            </div>
            <div className="ticket-divider"><span /><span /></div>
            <div className="ticket-bottom"><div><small>{t('YOUR TICKET')}</small><strong>{t('Digital & ready to show')}</strong></div><div className="fake-qr" aria-hidden="true"><span /><span /><span /><span /><span /><span /><span /><span /><span /></div></div>
          </div>
          <div className="art-caption"><span className="caption-icon" aria-hidden="true">⌁</span><span><strong>{t('One less thing to carry')}</strong><small>{t('Your ticket stays right here.')}</small></span></div>
          <div className="art-spark spark-one" aria-hidden="true">✳</div>
          <div className="art-spark spark-two" aria-hidden="true">✳</div>
        </div>
      </section>

      <section className="how-section">
        <div className="page-width">
          <div className="section-heading">
            <div><p className="eyebrow">{t('THREE QUICK STEPS')}</p><h2>{t('From bus to destination.')}</h2></div>
            <p>{t('Everything you need for the ride, in one simple flow.')}</p>
          </div>
          <div className="step-grid">
            {steps.map((step) => (
              <article className="step-card" key={step.number}>
                <span className="step-number">{step.number}</span>
                <h3>{t(step.title)}</h3>
                <p>{t(step.text)}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="role-section page-width">
        <div className="role-panel">
          <div className="role-panel-copy"><p className="eyebrow">{t('MADE FOR THE WHOLE JOURNEY')}</p><h2>{t('One service.')}<br />{t('Two ways in.')}</h2><p>{t('Browse route and stop details, or sign in to see the conductor’s assigned trip.')}</p></div>
          <div className="role-links">
            <Link className="role-link" to="/passenger"><span className="role-icon passenger-icon" aria-hidden="true">P</span><span><small>{t('FOR RIDERS')}</small><strong>{t('Passenger portal')}</strong></span><span className="role-arrow" aria-hidden="true">↗</span></Link>
            <Link className="role-link" to="/conductor"><span className="role-icon conductor-icon" aria-hidden="true">C</span><span><small>{t('FOR THE CREW')}</small><strong>{t('Conductor portal')}</strong></span><span className="role-arrow" aria-hidden="true">↗</span></Link>
          </div>
        </div>
      </section>
    </>
  );
}
