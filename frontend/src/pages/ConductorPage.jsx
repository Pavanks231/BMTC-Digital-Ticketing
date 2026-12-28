import { ScanQrCode } from 'lucide-react';
import { PortalMenu, Profile } from '../components/PortalTools.jsx';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext.jsx';
import api from '../services/api.js';
import './ConductorPage.css';
import PasswordInput from '../components/PasswordInput.jsx';
import ConductorTripSetup from '../components/ConductorTripSetup.jsx';

const ConductorQrScanner = lazy(() => import('../components/ConductorQrScanner.jsx'));

function serviceError(error) {
  return error.response?.data?.message
    || 'Could not connect to the ticketing service. Make sure the backend and MySQL are running.';
}

export default function ConductorPage() {
  const { language, t } = useLanguage();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const conductorSection = pathname.split('/')[2] || 'home';
  const [dashboard, setDashboard] = useState(null);
  const [selectedStopSequence, setSelectedStopSequence] = useState('');
  const [conductorIdentifier, setConductorIdentifier] = useState('DEMO-CON-001');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [messageType, setMessageType] = useState('error');
  const [busy, setBusy] = useState(false);
  const [updatingStop, setUpdatingStop] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [verificationHistory, setVerificationHistory] = useState([]);
  const [verificationHistoryLoading, setVerificationHistoryLoading] = useState(false);
  const [verificationHistoryError, setVerificationHistoryError] = useState('');
  const [studentPassHistory, setStudentPassHistory] = useState([]);
  const [studentPassHistoryError, setStudentPassHistoryError] = useState('');
  const [commuterPassHistory, setCommuterPassHistory] = useState([]);
  const [commuterPassHistoryError, setCommuterPassHistoryError] = useState('');
  const [scanResult, setScanResult] = useState(null);
  const [scanError, setScanError] = useState('');
  const [scanningQr, setScanningQr] = useState(false);
  const [assistedPassId, setAssistedPassId] = useState('');
  const [assistedDestination, setAssistedDestination] = useState('');
  const [assistedBusy, setAssistedBusy] = useState(false);
  const [assistedMessage, setAssistedMessage] = useState('');
  const [assistedError, setAssistedError] = useState('');

  useEffect(() => {
    api.get('/conductor/dashboard')
      .then(({ data }) => {
        setDashboard(data);
        setSelectedStopSequence(data.trip?.currentStopSequence ? String(data.trip.currentStopSequence) : '');
      })
      .catch((error) => {
        if (error.response?.status !== 401) setMessage(serviceError(error));
      })
      .finally(() => setCheckingSession(false));
  }, []);

  useEffect(() => {
    if (!dashboard?.conductor.id) {
      setVerificationHistory([]);
      setVerificationHistoryLoading(false);
      setVerificationHistoryError('');
      return undefined;
    }

    let current = true;
    setVerificationHistoryLoading(true);
    setVerificationHistoryError('');
    api.get('/conductor/tickets/verification-history')
      .then(({ data }) => { if (current) setVerificationHistory(data.verifications); })
      .catch((error) => {
        if (current) setVerificationHistoryError(serviceError(error));
      })
      .finally(() => { if (current) setVerificationHistoryLoading(false); });
    api.get('/conductor/passes/verification-history')
      .then(({ data }) => { if (current) setCommuterPassHistory(data.verifications); })
      .catch((error) => { if (current) setCommuterPassHistoryError(serviceError(error)); });
    api.get('/conductor/student-passes/verification-history')
      .then(({ data }) => { if (current) setStudentPassHistory(data.verifications); })
      .catch((error) => { if (current) setStudentPassHistoryError(serviceError(error)); });
    return () => { current = false; };
  }, [dashboard?.conductor.id]);

  async function handleSubmit(event) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    setMessageType('error');

    try {
      await api.post('/conductor/auth/login', { identifier: conductorIdentifier, password });
      const { data } = await api.get('/conductor/dashboard');
      setDashboard(data);
      setSelectedStopSequence(data.trip?.currentStopSequence ? String(data.trip.currentStopSequence) : '');
      setPassword('');
    } catch (error) {
      setMessage(serviceError(error));
      setMessageType('error');
    } finally {
      setBusy(false);
    }
  }

  async function handleCurrentStopUpdate(event) {
    event.preventDefault();
    if (!dashboard?.trip || !selectedStopSequence) return;

    setUpdatingStop(true);
    setMessage('');
    setMessageType('error');
    try {
      const { data } = await api.patch('/conductor/trips/current-stop', {
        tripId: dashboard.trip.id,
        sequenceNumber: Number(selectedStopSequence),
      });
      setDashboard(data.dashboard);
      setSelectedStopSequence(String(data.dashboard.trip.currentStopSequence));
      setMessage(data.message || 'Current stop updated.');
      setMessageType('success');
    } catch (error) {
      setMessage(serviceError(error));
      setMessageType('error');
    } finally {
      setUpdatingStop(false);
    }
  }

  async function handleQrScanned({ kind, publicId }) {
    const endpoints = {
      ticket: '/conductor/tickets/verify',
      commuter_pass: '/conductor/passes/verify',
      student_pass: '/conductor/student-passes/verify',
    };
    setScanningQr(true);
    setScanResult(null);
    setScanError('');
    try {
      const { data } = await api.post(endpoints[kind], { publicId });
      setScanResult({ kind, publicId, verification: data.verification });
      const historyEndpoints = {
        ticket: ['/conductor/tickets/verification-history', setVerificationHistory, setVerificationHistoryError],
        commuter_pass: ['/conductor/passes/verification-history', setCommuterPassHistory, setCommuterPassHistoryError],
        student_pass: ['/conductor/student-passes/verification-history', setStudentPassHistory, setStudentPassHistoryError],
      };
      const [historyEndpoint, setHistory, setHistoryError] = historyEndpoints[kind];
      try {
        const history = await api.get(historyEndpoint);
        setHistory(history.data.verifications);
        setHistoryError('');
      } catch (error) {
        setHistoryError(serviceError(error));
      }
    } catch (error) {
      setScanError(serviceError(error));
    } finally {
      setScanningQr(false);
    }
  }

  function openAssistedTicket() {
    if (scanResult?.kind !== 'student_pass' || !scanResult.verification.accepted) return;
    setAssistedPassId(scanResult.publicId);
    setAssistedDestination('');
    setAssistedMessage('');
    setAssistedError('');
    navigate('/conductor/assisted');
  }

  async function handleAssistedTicket(event) {
    event.preventDefault();
    if (!assistedPassId || !assistedDestination) return;
    setAssistedBusy(true);
    setAssistedError('');
    setAssistedMessage('');
    try {
      const { data } = await api.post('/conductor/tickets/assisted', {
        studentPassPublicId: assistedPassId,
        destinationStopSequence: Number(assistedDestination),
      });
      setAssistedMessage(data.message || t('Assisted student ticket created.'));
      setAssistedPassId('');
      setAssistedDestination('');
    } catch (error) {
      setAssistedError(serviceError(error));
    } finally {
      setAssistedBusy(false);
    }
  }

  async function handleSignOut() {
    try {
      await api.post('/conductor/auth/logout');
      setDashboard(null);
      setSelectedStopSequence('');
      setScanResult(null);
      setMessage('You have signed out.');
      setMessageType('success');
      navigate('/', { replace: true });
    } catch (error) {
      setMessage(serviceError(error));
      setMessageType('error');
    }
  }

  const recentScans = [
    ...verificationHistory.map((entry) => ({ ...entry, kind: 'ticket' })),
    ...commuterPassHistory.map((entry) => ({ ...entry, kind: 'commuter_pass' })),
    ...studentPassHistory.map((entry) => ({ ...entry, kind: 'student_pass' })),
  ].sort((a, b) => new Date(b.verifiedAt) - new Date(a.verifiedAt)).slice(0, 50);

  const scanKindLabel = (kind) => t({
    ticket: 'Ticket',
    commuter_pass: 'Commuter pass',
    student_pass: 'Student pass',
  }[kind] || 'Pass');

  if (!checkingSession && dashboard && conductorSection === 'profile') {
    return <Profile role="conductor" account={dashboard.conductor} trip={dashboard.trip} signOut={handleSignOut} />;
  }
  if (!checkingSession && !dashboard) return <Navigate to="/" replace />;

  return (
    <section className="portal-page page-width conductor-page">
      {!['home', 'scan'].includes(conductorSection) && <Link className="back-link" to="/conductor">← {t('Back to dashboard')}</Link>}

      {checkingSession ? (
        <div className="portal-card auth-card" role="status">
          <p className="eyebrow">{t('CONDUCTOR PORTAL')}</p>
          <p className="portal-description morph-loading">{t('Checking your sign-in…')}</p>
        </div>
      ) : dashboard ? (
        <section className="conductor-dashboard" aria-label={conductorSection === 'scan' ? t('Ticket and pass scanner') : undefined} aria-labelledby={conductorSection === 'scan' ? undefined : 'dashboard-title'}>
            <PortalMenu role="conductor" />
          {conductorSection !== 'scan' && <div className="dashboard-heading">
            <div>
              <p className="eyebrow">{t('CONDUCTOR PORTAL')}</p>
              <h1 id="dashboard-title">{conductorSection === 'home' ? t('Welcome, {name}.', { name: dashboard.conductor.fullName.split(' ')[0] }) : t({ route: 'Route and direction', stops: 'Update current stop', scan: 'Ticket and pass scanner', assisted: 'Assisted student ticket', history: 'Verification history' }[conductorSection] || 'Conductor services')}</h1>
              <p className="portal-description">{conductorSection === 'home'
                ? t('Manage your assigned bus, update its stop, and verify passenger tickets and passes.')
                : t('Active trip: {bus} · Route {route} {direction}', { bus: dashboard.trip?.busRegistrationNumber || t('No bus assigned'), route: dashboard.trip?.routeCode || '—', direction: t(dashboard.trip?.direction || '') })}</p>
            </div>
            <button className="button button-secondary dashboard-signout" type="button" onClick={handleSignOut}>{t('Sign out')}</button>
          </div>}

          {message && <p className={`auth-message ${messageType}`} role={messageType === 'error' ? 'alert' : 'status'}>{t(message)}</p>}

          {['home', 'route'].includes(conductorSection) && <ConductorTripSetup trip={dashboard.trip} onChange={data => {
            setDashboard(data);
            setSelectedStopSequence(data.trip?.currentStopSequence ? String(data.trip.currentStopSequence) : '');
            setScanResult(null);
            setAssistedPassId('');
            setAssistedDestination('');
          }} />}

          {dashboard.trip && ['home', 'route', 'stops'].includes(conductorSection) ? (
            <div className="trip-layout">
              <article className="trip-summary">
                <div className="trip-summary-top">
                  <span className="trip-status"><i /> {t('Trip in progress')}</span>
                  <span className="trip-code">{dashboard.trip.code}</span>
                </div>
                <p className="eyebrow">{t('ASSIGNED BUS')}</p>
                <h2>{dashboard.trip.busRegistrationNumber}</h2>
                <div className="trip-route-title">
                  <span>{t('ROUTE')} {dashboard.trip.routeCode}</span>
                  <strong>{dashboard.trip.routeName} · {dashboard.trip.direction}</strong>
                  <small>{dashboard.trip.description}</small>
                </div>
                <div className="current-stop-panel">
                  <span>{t('Current stop')}</span>
                  <strong>{dashboard.trip.currentStop || t('Not set')}</strong>
                  <small>{t('Stop {current} of {total}', { current: dashboard.trip.currentStopSequence, total: dashboard.trip.stops.length })}</small>
                  {dashboard.trip.currentStopUpdatedAt && <small>{t('Last updated {time}', { time: new Date(dashboard.trip.currentStopUpdatedAt).toLocaleTimeString(language === 'kn' ? 'kn-IN' : 'en-IN', { hour: 'numeric', minute: '2-digit' }) })}</small>}
                </div>
                {conductorSection === 'stops' && <form className="stop-update-form" onSubmit={handleCurrentStopUpdate}>
                  <label htmlFor="current-stop-sequence">{t('Set the current bus stop')}
                    <select
                      id="current-stop-sequence"
                      value={selectedStopSequence}
                      onChange={(event) => setSelectedStopSequence(event.target.value)}
                      required
                    >
                      {dashboard.trip.stops.map((stop) => (
                        <option key={stop.sequence} value={stop.sequence}>{t('Stop {sequence}', { sequence: stop.sequence })}: {stop.name}</option>
                      ))}
                    </select>
                  </label>
                  <button
                    className="button button-primary stop-update-button"
                    type="submit"
                    disabled={updatingStop || !selectedStopSequence || Number(selectedStopSequence) === dashboard.trip.currentStopSequence}
                  >
                    {updatingStop ? t('Updating stop…') : t('Update current stop')}
                  </button>
                  <p className="dashboard-note">{t('Passengers scanning this bus’s static QR will see the updated boarding stop.')}</p>
                </form>}
              </article>

            </div>
          ) : !dashboard.trip && ['home', 'route', 'stops'].includes(conductorSection) ? (
            <article className="trip-empty">
              <h2>{t('No active trip assigned')}</h2>
              <p className="portal-description">{t('Choose an available bus and route from the dashboard to start your trip.')}</p>
            </article>
          ) : null}

          {conductorSection === 'home' && (
            <nav className="conductor-hub-grid" aria-label={t('Conductor tools')}>
              <Link className="conductor-hub-card" to="/conductor/route"><span className="hub-card-index">01</span><span><strong>{t('Choose your bus and route')}</strong><small>{t('Review your active route, direction, and ordered stops.')}</small></span><span className="hub-card-arrow" aria-hidden="true">→</span></Link>
              <Link className="conductor-hub-card" to="/conductor/stops"><span className="hub-card-index">02</span><span><strong>{t('Update current stop')}</strong><small>{t('Set the boarding point passengers see after scanning the bus QR.')}</small></span><span className="hub-card-arrow" aria-hidden="true">→</span></Link>
              <Link className="conductor-hub-card" to="/conductor/scan"><span className="hub-card-index">03</span><span><strong>{t('Unified QR scanner')}</strong><small>{t('Verify passenger tickets, commuter passes, and student passes.')}</small></span><span className="hub-card-arrow" aria-hidden="true">→</span></Link>
              <Link className="conductor-hub-card" to="/conductor/history"><span className="hub-card-index">04</span><span><strong>{t('Verification history')}</strong><small>{t('Review recent ticket and pass checks.')}</small></span><span className="hub-card-arrow" aria-hidden="true">→</span></Link>
            </nav>
          )}

          {(conductorSection === 'scan' || conductorSection === 'history') && <section className={conductorSection === 'scan' ? 'scan-entry' : 'ticket-verification-panel'} aria-labelledby="ticket-verification-title">
            {conductorSection === 'scan' ? <header className="scan-entry-heading">
              <span className="scan-entry-icon"><ScanQrCode size={30} aria-hidden="true"/></span>
              <h1 id="ticket-verification-title">{t('Scan ticket or pass')}</h1>
              {dashboard.trip && <p>{t('Point your camera at the passenger’s QR code.')}</p>}
            </header> : <h2 id="ticket-verification-title">{t('Recent verification history')}</h2>}
            {conductorSection === 'scan' && (dashboard.trip ? (
              <Suspense fallback={<p className="auth-hint">{t('Preparing QR scanner…')}</p>}>
                <ConductorQrScanner onQrScanned={handleQrScanned} disabled={scanningQr} />
              </Suspense>
            ) : (
              <p className="verification-no-trip">{t('Scanning is disabled because there is no active trip assigned.')}</p>
            ))}
            {conductorSection === 'scan' && scanningQr && <p className="auth-message" role="status">{t('Checking ticket or pass against this trip…')}</p>}
            {conductorSection === 'scan' && scanError && <p className="auth-message error" role="alert">{scanError}</p>}
            {conductorSection === 'scan' && scanResult && (() => {
              const { kind, verification } = scanResult;
              const label = kind === 'ticket'
                ? (verification.accepted ? 'TICKET ACCEPTED' : 'NOT ACCEPTED')
                : kind === 'student_pass'
                  ? (verification.accepted ? 'STUDENT PASS APPROVED' : 'STUDENT PASS NOT APPROVED')
                  : (verification.accepted ? 'PASS ACCEPTED' : 'PASS NOT ACCEPTED');
              return (
                <article className={'ticket-verification-result ' + (verification.accepted ? 'accepted' : 'rejected')} role={verification.accepted ? 'status' : 'alert'}>
                  <span>{t(label)}</span>
                  <strong>{t(verification.message)}</strong>
                  {verification.ticket && (
                    <div className="verified-ticket-details">
                      <p><b>{t('Ticket')}</b> {verification.ticket.reference} · <b>{t('BUS')}</b> {verification.ticket.busRegistrationNumber}</p>
                      <p><b>{t('ROUTE')}</b> {verification.ticket.routeCode} {verification.ticket.direction} · {verification.ticket.tripCode}</p>
                      <p><b>{t('Journey')}</b> {verification.ticket.boardingStop} to {verification.ticket.destinationStop}</p>
                      <p><b>{t('Passengers')}</b> {verification.ticket.passengerCount} · <b>{t('Fare')}</b> {new Intl.NumberFormat('en-IN', { style: 'currency', currency: verification.ticket.currency }).format(verification.ticket.fareTotal)}</p>
                    </div>
                  )}
                  {verification.pass && (
                    <div className="verified-ticket-details">
                      <p><b>{t('Pass')}</b> {verification.pass.reference}</p>
                      {kind === 'commuter_pass' ? (
                        <>
                          <p>{t(verification.pass.period)} · {t(verification.pass.service)}</p>
                          <p><b>{t('Coverage')}</b> {t(verification.pass.coverage)}</p>
                          {verification.trip && <p><b>{t('ROUTE')}</b> {verification.trip.routeCode} · {t(verification.trip.serviceType)} · {t(verification.trip.areaScope)}</p>}
                        </>
                      ) : (
                        <>
                          <p><b>{t('Assigned route')}</b> {verification.pass.routeCode} · {verification.pass.direction}</p>
                          {verification.trip && <p><b>{t('Active trip')}</b> {verification.trip.routeCode} · {verification.trip.direction}</p>}
                          <p><b>{t('Expected starting point')}</b> {verification.pass.startingPoint || t('Not assigned')}</p>
                          {verification.trip?.currentStop && <p><b>{t('Checked at stop')}</b> {verification.trip.currentStop}</p>}
                          {verification.result === 'wrong_starting_point' && <p className="student-pass-start-error">{t('Wrong starting point: this pass must be used from {stop}.', { stop: verification.pass.startingPoint || t('Not assigned') })}</p>}
                        </>
                      )}
                      <p><b>{t('Validity')}</b> {verification.pass.validFrom} to {verification.pass.validUntil}</p>
                    </div>
                  )}
                  {kind === 'student_pass' && verification.accepted && <button type="button"
                    className="button button-secondary" onClick={openAssistedTicket}>
                    {t('Issue student ticket')}
                  </button>}
                </article>
              );
            })()}
            {conductorSection === 'history' && <div className="verification-history">
              <div className="verification-history-heading">
                <div><p className="eyebrow">{t('AUDIT LOG')}</p><h3>{t('Recent ticket and pass scans')}</h3></div>
                <span>{recentScans.length} {t('recent')}</span>
              </div>
              {verificationHistoryLoading && <p className="auth-hint" role="status">{t('Loading verification history…')}</p>}
              {[verificationHistoryError, commuterPassHistoryError, studentPassHistoryError].filter(Boolean).map((error) => <p className="auth-message error" role="alert" key={error}>{t(error)}</p>)}
              {!verificationHistoryLoading && recentScans.length === 0 ? (
                <p className="verification-history-empty">{t('Scanned tickets and passes for this conductor will appear here.')}</p>
              ) : (
                <ul className="verification-history-list">
                  {recentScans.map((entry, index) => (
                    <li className={'verification-history-entry ' + (entry.result === 'accepted' ? 'accepted' : '')} key={entry.kind + '-' + entry.reference + '-' + entry.verifiedAt + '-' + index}>
                      <span className="verification-outcome">{t(entry.result.replaceAll('_', ' '))}</span>
                      <span className="verification-entry-detail"><b>{scanKindLabel(entry.kind)}</b> · {entry.reference}{entry.routeCode ? ' · Route ' + entry.routeCode : ''}{entry.scannedStop ? ' · ' + entry.scannedStop : ''}{entry.expectedStop ? ' · ' + t('Expected starting point') + ': ' + entry.expectedStop : ''}{entry.service ? ' · ' + entry.service : ''}</span>
                      <time>{new Date(entry.verifiedAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</time>
                    </li>
                  ))}
                </ul>
              )}
            </div>}
          </section>}

          {conductorSection === 'assisted' && (
            <section className="assisted-ticket-panel" aria-labelledby="assisted-ticket-title">
              <div className="ticket-verification-heading">
                <div><p className="eyebrow">{t('STUDENT ASSISTANCE')}</p><h2 id="assisted-ticket-title">{t('Issue an individual student ticket')}</h2><p className="portal-description">{t('Choose a destination after verifying the student pass in the unified scanner.')}</p></div>
                {dashboard.trip && <span className="verification-trip-badge">{dashboard.trip.busRegistrationNumber} · {dashboard.trip.routeCode}</span>}
              </div>
              {dashboard.trip ? (
                <>
                  {!assistedPassId && !assistedMessage && <Link className="button button-primary" to="/conductor/scan">
                    {t('Open unified QR scanner')}
                  </Link>}
                  {assistedPassId && <form className="assisted-ticket-form" onSubmit={handleAssistedTicket}>
                    <p className="auth-message success" role="status">{t('Student pass QR captured. Choose a destination stop.')}</p>
                    <label htmlFor="assisted-destination">{t('Destination stop')}
                      <select id="assisted-destination" value={assistedDestination} onChange={(event) => setAssistedDestination(event.target.value)} required>
                        <option value="">{t('Choose a destination')}</option>
                        {dashboard.trip.stops.filter((stop) => stop.sequence > (dashboard.trip.currentStopSequence || 0)).map((stop) => <option key={stop.sequence} value={stop.sequence}>{t('Stop {sequence}', { sequence: stop.sequence })}: {stop.name}</option>)}
                      </select>
                    </label>
                    <button className="button button-primary" type="submit" disabled={assistedBusy || !assistedDestination}>{assistedBusy ? t('Issuing ticket…') : t('Issue student ticket')}</button>
                    <button className="button button-secondary" type="button" onClick={() => { setAssistedPassId(''); setAssistedDestination(''); setAssistedMessage(''); navigate('/conductor/scan'); }}> {t('Scan another pass')} </button>
                  </form>}
                </>
              ) : <p className="verification-no-trip">{t('An active trip is required before an assisted ticket can be issued.')}</p>}
              {assistedMessage && !assistedPassId && <p className="auth-message success" role="status">{t(assistedMessage)}</p>}
              {assistedError && <p className="auth-message error" role="alert">{t(assistedError)}</p>}
            </section>
          )}

          {dashboard.trip && conductorSection === 'route' && (
            <details className="stop-list-card" open={conductorSection === 'route'}>
              <summary className="stop-list-heading">
                <div>
                  <p className="eyebrow">{t('ROUTE STOPS')}</p>
                  <h2>{t('Journey sequence')}</h2>
                </div>
                <div className="stop-list-summary-meta">
                  <span>{dashboard.trip.stops.length} {t('stops')}</span>
                  <span className="stop-list-toggle-icon" aria-hidden="true">⌄</span>
                </div>
              </summary>
              <ol className="journey-stops">
                {dashboard.trip.stops.map((stop) => (
                  <li className={stop.isCurrent ? 'current' : ''} key={stop.sequence}>
                    <span className="journey-marker" aria-hidden="true">{stop.isCurrent ? '●' : ''}</span>
                    <span className="journey-stop-name">{stop.name}</span>
                    {stop.isCurrent && <span className="current-label">{t('CURRENT')}</span>}
                  </li>
                ))}
              </ol>
            </details>
          )}
        </section>
      ) : (
        <div className="portal-card auth-card">
          <span className="portal-icon conductor-icon" aria-hidden="true">C</span>
          <p className="eyebrow">{t('CONDUCTOR PORTAL')}</p>
          <h1>{t('Welcome')}<br /><span>{t('aboard.')}</span></h1>
          <p className="portal-description">{t('Sign in to view the bus and route assigned to your demo account.')}</p>

          <form className="auth-form" onSubmit={handleSubmit}>
            <label htmlFor="conductor-email">
              {t('Conductor ID')}
              <input id="conductor-email" name="identifier" autoComplete="username" maxLength={254} required value={conductorIdentifier} onChange={(event) => setConductorIdentifier(event.target.value)} />
            </label>
            <label htmlFor="conductor-password">
              {t('Password')}
              <PasswordInput id="conductor-password" name="password" autoComplete="current-password" minLength={8} maxLength={72} required value={password} onChange={(event) => setPassword(event.target.value)} />
            </label>
            <p className="auth-hint">{t('Demo conductor ID: DEMO-CON-001. Use DEMO_CONDUCTOR_PASSWORD from backend/.env; if unset, it uses the student demo password.')}</p>
            {message && <p className={`auth-message ${messageType}`} role={messageType === 'error' ? 'alert' : 'status'}>{t(message)}</p>}
            <button className="button button-primary auth-submit" type="submit" disabled={busy}>
              {busy ? t('Please wait…') : t('Sign in')} {!busy && <span aria-hidden="true">→</span>}
            </button>
          </form>
        </div>
      )}
    </section>
  );
}


