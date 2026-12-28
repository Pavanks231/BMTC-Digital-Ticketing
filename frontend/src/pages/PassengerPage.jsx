import { ScanQrCode } from 'lucide-react';
import ConcessionEvidenceForm from '../components/ConcessionEvidenceForm.jsx';
import { StudentApplication } from './StudentApplication.jsx';
import TransitPage from './TransitPage.jsx';
import { PortalMenu, Profile } from '../components/PortalTools.jsx';
import { loadRazorpayCheckout, purchasePass } from '../services/checkout.js';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext.jsx';
import api from '../services/api.js';
import './PassengerPage.css';
import PassengerTicketCard from '../components/PassengerTicketCard.jsx';
import TicketQrCode from '../components/TicketQrCode.jsx';
import PasswordInput from '../components/PasswordInput.jsx';

const BusQrScanner = lazy(() => import('../components/BusQrScanner.jsx'));
const PASSENGER_CATEGORIES = [
  { key: 'general', label: 'Adult / general' },
  { key: 'child', label: 'Child' },
  { key: 'senior_citizen', label: 'Senior citizen' },
  { key: 'student', label: 'Student' },
  { key: 'shakti', label: 'Shakti free ticket' },
];

function initialPassengerCounts(passenger) {
  const studentHasPass = Boolean(passenger?.hasValidStudentPass);
  return {
    general: studentHasPass ? '0' : '1',
    child: '0',
    senior_citizen: '0',
    shakti: '0',
    student: studentHasPass ? '1' : '0',
  };
}

function formatCurrency(amount, currency, locale = 'en-IN') {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(amount);
}

function formatPassDate(value, locale) {
  const [year, month, day] = value.split('-').map(Number);
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(year, month - 1, day));
}

export default function PassengerPage() {
  const { language, t } = useLanguage();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const passengerSection = pathname.split('/')[2] || 'home';
  const [mode, setMode] = useState('login');
  const [passenger, setPassenger] = useState(null);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [messageType, setMessageType] = useState('error');
  const [busy, setBusy] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [passCatalog, setPassCatalog] = useState(null);
  const [passCatalogLoading, setPassCatalogLoading] = useState(false);
  const [passCatalogError, setPassCatalogError] = useState('');
  const [commuterPasses, setCommuterPasses] = useState([]);
  const [commuterPassesLoading, setCommuterPassesLoading] = useState(false);
  const [commuterPassesError, setCommuterPassesError] = useState('');
  const [passIssuingCode, setPassIssuingCode] = useState('');
  const [passIssueNotice, setPassIssueNotice] = useState('');
  const [passIssueError, setPassIssueError] = useState('');
  const [studentPass, setStudentPass] = useState(null);
  const [studentPassLoading, setStudentPassLoading] = useState(false);
  const [studentPassError, setStudentPassError] = useState('');
  const [studentPassNumber, setStudentPassNumber] = useState('');
  const [studentPassActivationKey, setStudentPassActivationKey] = useState('');
  const [studentPassLinking, setStudentPassLinking] = useState(false);
  const [studentPassNotice, setStudentPassNotice] = useState('');
  const [boardingInfo, setBoardingInfo] = useState(null);
  const [boardingLoading, setBoardingLoading] = useState(false);
  const [boardingError, setBoardingError] = useState('');
  const [destinationSequence, setDestinationSequence] = useState('');
  const [passengerCounts, setPassengerCounts] = useState(initialPassengerCounts(null));
  const [fareQuote, setFareQuote] = useState(null);
  const [fareQuoteError, setFareQuoteError] = useState('');
  const [fareQuoteLoading, setFareQuoteLoading] = useState(false);
  const [ticketHistory, setTicketHistory] = useState([]);
  const [activeTicket, setActiveTicket] = useState(null);
  const [ticketHistoryLoading, setTicketHistoryLoading] = useState(false);
  const [ticketHistoryError, setTicketHistoryError] = useState('');
  const [ticketIssueLoading, setTicketIssueLoading] = useState(false);
  const [ticketIssueNotice, setTicketIssueNotice] = useState('');
  const [ticketIssueError, setTicketIssueError] = useState('');
  const [paymentConfig, setPaymentConfig] = useState(null);
  const [paymentConfigLoading, setPaymentConfigLoading] = useState(false);

  useEffect(() => {
    api.get('/auth/me')
      .then(({ data }) => {
        setPassenger(data.passenger);
        setPassengerCounts(initialPassengerCounts(data.passenger));
      })
      .catch(() => setPassenger(null))
      .finally(() => setCheckingSession(false));
  }, []);

  useEffect(() => {
    if (!passenger?.id) {
      setPaymentConfig(null);
      setPaymentConfigLoading(false);
      return undefined;
    }
    let current = true;
    setPaymentConfigLoading(true);
    api.get('/payments/config')
      .then(({ data }) => { if (current) setPaymentConfig(data); })
      .catch(() => { if (current) setPaymentConfig({ required: true, enabled: false, message: 'Could not check payment settings. Try again after the backend is available.' }); })
      .finally(() => { if (current) setPaymentConfigLoading(false); });
    return () => { current = false; };
  }, [passenger?.id]);

  useEffect(() => {
    if (!passenger?.id) {
      setStudentPass(null);
      setStudentPassLoading(false);
      setStudentPassError('');
      return undefined;
    }

    let current = true;
    setStudentPassLoading(true);
    setStudentPassError('');
    api.get('/student-passes/current')
      .then(({ data }) => { if (current) setStudentPass(data.pass); })
      .catch((error) => {
        if (current) setStudentPassError(error.response?.data?.message || 'Could not load your student pass QR.');
      })
      .finally(() => { if (current) setStudentPassLoading(false); });
    return () => { current = false; };
  }, [passenger?.id]);

  useEffect(() => {
    if (!passenger?.id) {
      setCommuterPasses([]);
      setCommuterPassesLoading(false);
      setCommuterPassesError('');
      return undefined;
    }

    let current = true;
    setCommuterPassesLoading(true);
    setCommuterPassesError('');
    api.get('/passes')
      .then(({ data }) => { if (current) setCommuterPasses(data.passes); })
      .catch((error) => {
        if (current) setCommuterPassesError(error.response?.data?.message || 'Could not load your travel passes.');
      })
      .finally(() => { if (current) setCommuterPassesLoading(false); });
    return () => { current = false; };
  }, [passenger?.id]);

  useEffect(() => {
    if (!passenger?.id) {
      setPassCatalog(null);
      setPassCatalogLoading(false);
      setPassCatalogError('');
      return undefined;
    }

    let current = true;
    setPassCatalogLoading(true);
    setPassCatalogError('');
    api.get('/passes/options')
      .then(({ data }) => { if (current) setPassCatalog(data.catalog); })
      .catch((error) => {
        if (current) setPassCatalogError(error.response?.data?.message || 'Could not load pass options. Please try again.');
      })
      .finally(() => { if (current) setPassCatalogLoading(false); });
    return () => { current = false; };
  }, [passenger?.id]);

  useEffect(() => {
    if (!passenger?.id) {
      setTicketHistory([]);
      setActiveTicket(null);
      setTicketHistoryLoading(false);
      setTicketHistoryError('');
      return undefined;
    }

    let current = true;
    setTicketHistoryLoading(true);
    setTicketHistoryError('');
    api.get('/tickets')
      .then(({ data }) => {
        if (!current) return;
        setTicketHistory(data.tickets);
        setActiveTicket((selected) => data.tickets.find((ticket) => ticket.publicId === selected?.publicId) || data.tickets[0] || null);
      })
      .catch((error) => {
        if (current) setTicketHistoryError(error.response?.data?.message || 'Could not load your ticket history.');
      })
      .finally(() => { if (current) setTicketHistoryLoading(false); });
    return () => { current = false; };
  }, [passenger?.id]);

  async function handleSubmit(event) {
    event.preventDefault();
    setBusy(true);
    setMessage('');

    try {
      const endpoint = mode === 'register' ? '/auth/register' : '/auth/login';
      const payload = mode === 'register' ? { fullName, email, password } : { email, password };
      const { data } = await api.post(endpoint, payload);
      setPassenger(data.passenger);
      setPassengerCounts(initialPassengerCounts(data.passenger));
      setPassword('');
      setMessage(mode === 'register' ? 'Your passenger account is ready.' : 'You are signed in.');
      setMessageType('success');
    } catch (error) {
      setMessage(
        error.response?.data?.message ||
        'Could not connect to the ticketing service. Make sure the backend and MySQL are running.',
      );
      setMessageType('error');
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    try {
      await api.post('/auth/logout');
      setPassenger(null);
      setStudentPass(null);
      setBoardingInfo(null);
      setFareQuote(null);
      setDestinationSequence('');
      setTicketHistory([]);
      setActiveTicket(null);
      setMode('login');
      setMessage('You have signed out.');
      setMessageType('success');
      navigate('/', { replace: true });
    } catch {
      setMessage('Could not reach the ticketing service to sign out.');
      setMessageType('error');
    }
  }

  async function handleBusScanned(registrationNumber) {
    setTicketIssueNotice('');
    setTicketIssueError('');
    setBoardingInfo(null);
    setBoardingError('');
    setFareQuote(null);
    setFareQuoteError('');
    setDestinationSequence('');
    setBoardingLoading(true);
    try {
      const { data } = await api.get(`/transit/buses/${encodeURIComponent(registrationNumber)}/boarding`);
      setBoardingInfo(data);
      setDestinationSequence(data.trip?.destinations?.[0] ? String(data.trip.destinations[0].sequence) : '');
    } catch (error) {
      if (error.response?.status === 409 && error.response.data.bus) {
        setBoardingInfo({ bus: error.response.data.bus, trip: null });
      } else {
        setBoardingError(error.response?.data?.message || 'Could not look up this bus. Check your connection and try again.');
      }
    } finally {
      setBoardingLoading(false);
    }
  }

  async function handleFareQuote(event) {
    event.preventDefault();
    if (!boardingInfo?.trip || !destinationSequence) return;

    const counts = PASSENGER_CATEGORIES
      .map(({ key }) => ({ category: key, count: Number(passengerCounts[key]) }))
      .filter((item) => item.count > 0);
    setFareQuote(null);
    setFareQuoteError('');
    setFareQuoteLoading(true);
    try {
      const { data } = await api.post(
        `/transit/buses/${encodeURIComponent(boardingInfo.bus.registrationNumber)}/fare-quote`,
        {
          bookingToken: boardingInfo.bookingToken,
          destinationStopSequence: Number(destinationSequence),
          passengerCounts: counts,
        },
      );
      setFareQuote(data.quote);
    } catch (error) {
      setFareQuoteError(error.response?.data?.message || 'Could not calculate a fare estimate. Please try again.');
      if (error.response?.status === 409) {
        setTicketIssueNotice(error.response.data.message || 'Scan the bus QR again before booking.');
        setBoardingInfo(null);
        setFareQuote(null);
        setDestinationSequence('');
      }
    } finally {
      setFareQuoteLoading(false);
    }
  }

  async function handleIssueTicket() {
    if (!boardingInfo?.trip || !destinationSequence) return;
    const counts = PASSENGER_CATEGORIES
      .map(({ key }) => ({ category: key, count: Number(passengerCounts[key]) }))
      .filter((item) => item.count > 0);

    setTicketIssueLoading(true);
    setTicketIssueError('');
    let checkoutOpened = false;
    const bookingRequest = {
        registrationNumber: boardingInfo.bus.registrationNumber,
        bookingToken: boardingInfo.bookingToken,
        destinationStopSequence: Number(destinationSequence),
        passengerCounts: counts,
    };
    const completeTicketIssue = (ticket, notice = 'Ticket issued. Scan the bus QR again before booking another ticket.') => {
      setActiveTicket(ticket);
      setTicketHistory((current) => [ticket, ...current.filter((item) => item.publicId !== ticket.publicId)].slice(0, 50));
      setTicketIssueNotice(notice);
      setTicketIssueError('');
      setBoardingInfo(null);
      setFareQuote(null);
      setDestinationSequence('');
    };
    try {
      if (!paymentConfig || paymentConfigLoading) throw new Error('Checking ticket payment settings. Please wait and try again.');
      if (paymentConfig.required && fareQuote?.fare?.total > 0) {
        if (!paymentConfig.enabled) throw new Error(paymentConfig.message || 'Online test payments are not configured.');
        const { data: orderData } = await api.post('/payments/ticket-order', bookingRequest);
        if (orderData.ticket) {
          completeTicketIssue(orderData.ticket);
          return;
        }
        const RazorpayCheckout = await loadRazorpayCheckout();
        if (!RazorpayCheckout) throw new Error('Secure checkout is unavailable in this browser.');
        const checkout = new RazorpayCheckout({
          key: orderData.order.keyId,
          amount: orderData.order.amount,
          currency: orderData.order.currency,
          name: 'BMTC Digital Ticketing',
          description: `Ticket for route ${boardingInfo.trip.routeCode}`,
          order_id: orderData.order.orderId,
          theme: { color: '#176c52' },
          handler: async (paymentResponse) => {
            try {
              const { data } = await api.post('/payments/ticket-order/verify', paymentResponse);
              completeTicketIssue(data.ticket, data.message || 'Payment verified and ticket issued.');
            } catch (error) {
              setTicketIssueError(error.response?.data?.message || 'Payment was received, but ticket verification could not finish. Refresh ticket history before retrying.');
            } finally {
              setTicketIssueLoading(false);
            }
          },
          modal: { ondismiss: () => setTicketIssueLoading(false) },
        });
        checkout.on('payment.failed', () => {
          setTicketIssueError('Payment was not completed. Your ticket has not been issued.');
          setTicketIssueLoading(false);
        });
        checkout.open();
        checkoutOpened = true;
        return;
      }
      const { data } = await api.post('/tickets', bookingRequest);
      completeTicketIssue(data.ticket);
    } catch (error) {
      setTicketIssueError(error.response?.data?.message || 'Could not create the ticket. Please request a new fare estimate and try again.');
      if (error.response?.status === 409) {
        setTicketIssueNotice(error.response.data.message || 'Scan the bus QR again before booking another ticket.');
        setBoardingInfo(null);
        setFareQuote(null);
        setDestinationSequence('');
      }
    } finally {
      if (!checkoutOpened) setTicketIssueLoading(false);
    }
  }

  async function handleLinkStudentPass(event) {
    event.preventDefault();
    setStudentPassLinking(true);
    setStudentPassError('');
    setStudentPassNotice('');
    try {
      const { data } = await api.post('/student-passes/link', {
        passNumber: studentPassNumber,
        activationKey: studentPassActivationKey,
      });
      setStudentPass(data.pass);
      setPassenger((current) => ({ ...current, hasValidStudentPass: true }));
      setPassengerCounts((current) => ({ ...current, general: '0', student: '1' }));
      setStudentPassNumber('');
      setStudentPassActivationKey('');
      setFareQuote(null);
      setStudentPassNotice(data.message || 'Student pass linked and verified.');
    } catch (error) {
      setStudentPassError(error.response?.data?.message || 'Could not link the student pass. Check the pass number and key.');
    } finally {
      setStudentPassLinking(false);
    }
  }

  async function handleIssuePass(option) {
    if (passIssuingCode || !paymentConfig || paymentConfigLoading) return;
    setPassIssuingCode(option.code);
    setPassIssueNotice('');
    setPassIssueError('');
    try {
      let pass;
      if (paymentConfig.required) {
        const purchase = await purchasePass(passenger.id, option, t);
        if (!purchase) {
          setPassIssueNotice('Checkout closed. Select the same pass to resume or check payment.');
          return;
        }
        pass = purchase;
      } else {
        const { data } = await api.post('/passes/issue', { optionCode: option.code });
        pass = data.pass;
      }
      setCommuterPasses((current) => [pass, ...current.filter((item) => item.publicId !== pass.publicId)].slice(0, 50));
      setPassIssueNotice(pass.paymentStatus === 'paid' ? 'Payment verified. Your pass is ready.' : 'Demo pass issued. No payment was taken.');
    } catch (error) {
      setPassIssueError(error.response?.data?.message || 'Could not complete checkout. Select the same pass to check payment.');
    } finally {
      setPassIssuingCode('');
    }
  }

  async function handleRefreshTicketHistory() {
    setTicketHistoryLoading(true);
    setTicketHistoryError('');
    try {
      const { data } = await api.get('/tickets');
      setTicketHistory(data.tickets);
      setActiveTicket((selected) => data.tickets.find((ticket) => ticket.publicId === selected?.publicId) || data.tickets.find((ticket) => ticket.status === 'valid') || data.tickets[0] || null);
    } catch (error) {
      setTicketHistoryError(error.response?.data?.message || 'Could not load your ticket history.');
    } finally {
      setTicketHistoryLoading(false);
    }
  }

  const activeTickets = ticketHistory.filter((ticket) => ticket.status === 'valid');
  const usedTickets = ticketHistory.filter((ticket) => ticket.status === 'used');
  const otherTickets = ticketHistory.filter((ticket) => !['valid', 'used'].includes(ticket.status));
  const dashboardTicket = activeTickets[0] || null;

  if (!checkingSession && passenger && passengerSection === 'student-application') return <><PortalMenu role='passenger'/><StudentApplication/></>;
  if (!checkingSession && passenger && passengerSection === 'routes') return <><PortalMenu role="passenger"/><TransitPage passengerView /></>;
  if (!checkingSession && passenger && passengerSection === 'profile') {
    return <Profile role="passenger" account={passenger} pass={studentPass} tickets={ticketHistoryLoading || ticketHistoryError ? null : ticketHistory} passes={commuterPassesLoading || commuterPassesError ? null : commuterPasses} signOut={handleSignOut} />;
  }
  if (!checkingSession && !passenger) return <Navigate to="/" replace />;

  return (
    <section className="portal-page page-width">
      {!passenger && <Link className="back-link" to="/">← {t('Back to home')}</Link>}
      <div className={`portal-card auth-card ${passenger ? 'passenger-dashboard-card' : ''}`}>
        <span className="portal-icon passenger-icon" aria-hidden="true">P</span>
        <p className="eyebrow">{t('PASSENGER PORTAL')}</p>

        {checkingSession ? (
          <p className="portal-description morph-loading" role="status">{t('Checking your sign-in…')}</p>
        ) : passenger ? (
          <div className={`signed-in-view passenger-view-${passengerSection}`}>
            <PortalMenu role="passenger" />
            {passengerSection === 'home' ? (
              <>
                <div className="passenger-welcome">
                  <p className="eyebrow">{t('PASSENGER PORTAL')}</p>
                  <h1>{t('Welcome')}, {passenger.fullName.split(' ')[0]}.</h1>
                  <p>{t('Choose what you need for your journey.')}</p>
                  <button className="button button-secondary passenger-signout" type="button" onClick={handleSignOut}>{t('Sign out')}</button>
                </div>
                <article className="passenger-active-banner">
                  <div>
                    <strong>{dashboardTicket ? t('Active ticket on your journey') : t('Ready for your next journey')}</strong>
                    <p>{dashboardTicket
                      ? `${dashboardTicket.routeCode || ''} · ${dashboardTicket.boardingStop.name} → ${dashboardTicket.destinationStop.name}`
                      : t('Scan the bus QR when you board to book a ticket.')}</p>
                  </div>
                  <span className="passenger-live-dot" aria-hidden="true" />
                </article>
                <nav className="passenger-hub-grid" aria-label={t('Passenger services')}>
                  <Link className="passenger-hub-card" to="/passenger/scan">
                    <span className="hub-card-index">01</span>
                    <span><strong>{t('Scan bus QR and book')}</strong><small>{t('Choose your destination and get a server-calculated fare.')}</small></span>
                    <span className="hub-card-arrow" aria-hidden="true">→</span>
                  </Link>
                  <Link className="passenger-hub-card" to="/passenger/tickets">
                    <span className="hub-card-index">02</span>
                    <span><strong>{t('My tickets and receipts')}</strong><small>{t('Open active, used, and past tickets.')}</small></span>
                    <span className="hub-card-arrow" aria-hidden="true">→</span>
                  </Link>
                  <Link className="passenger-hub-card" to="/passenger/student-pass">
                    <span className="hub-card-index">03</span>
                    <span><strong>{t('Student pass')}</strong><small>{t('Link a pass and show its verified QR code.')}</small></span>
                    <span className="hub-card-arrow" aria-hidden="true">→</span>
                  </Link>
                  <Link className="passenger-hub-card" to="/passenger/passes">
                    <span className="hub-card-index">04</span>
                    <span><strong>{t('Commuter and senior passes')}</strong><small>{t('View pass options, eligibility, and issued passes.')}</small></span>
                    <span className="hub-card-arrow" aria-hidden="true">→</span>
                  </Link>
                  <Link className="passenger-hub-card verification-shortcut" to="/passenger/verify-senior"><strong>{t('Verify senior citizen')}</strong><span className="hub-card-arrow" aria-hidden="true">→</span></Link>
                  <Link className="passenger-hub-card verification-shortcut" to="/passenger/verify-shakti"><strong>{t('Female verification (Shakti)')}</strong><span className="hub-card-arrow" aria-hidden="true">→</span></Link>
                </nav>
              </>
            ) : passengerSection !== 'scan' && (
              <div className="task-page-heading">
                <Link className="back-link" to="/passenger">← {t('Back to dashboard')}</Link>
                <p className="eyebrow">{t('PASSENGER SERVICES')}</p>
                <h1>{t({ scan: 'Scan bus QR and book', tickets: 'My tickets and receipts', 'student-pass': 'Student pass', passes: 'Commuter and senior passes', 'verify-senior': 'Verify senior citizen', 'verify-shakti': 'Female verification (Shakti)' }[passengerSection] || 'Passenger services')}</h1>
              </div>
            )}
            {['verify-senior', 'verify-shakti'].includes(passengerSection) && (
              <section className="senior-verification-panel">
                <h2>{t('Document verification')}</h2>
                <p>{t(passengerSection === 'verify-senior'
                  ? 'Senior concessions require verified proof of age.'
                  : 'Shakti free travel covers eligible Karnataka residents on approved ordinary and express routes.')}</p>
                {passenger.verifiedConcessions?.includes(passengerSection === 'verify-senior' ? 'senior_citizen' : 'shakti')
                  ? <Link className="button button-primary" to="/passenger/scan">{t('Scan bus QR and book')}</Link>
                  : <ConcessionEvidenceForm key={passengerSection} senior={passengerSection === 'verify-senior'}/>} 
              </section>
            )}
            {passengerSection === 'scan' && <section className={boardingInfo ? 'boarding-panel' : 'scan-entry'} aria-label={t('Scan bus QR and book')}>
              {!boardingInfo && <header className="scan-entry-heading">
                <span className="scan-entry-icon"><ScanQrCode size={30} aria-hidden="true"/></span>
                <h1>{t('Scan bus QR and book')}</h1>
                <p>{t('Point your camera at the QR code inside the bus.')}</p>
              </header>}
              {ticketIssueNotice && <p className="auth-message success" role="status">{t(ticketIssueNotice)}</p>}
              <Suspense fallback={<p className="auth-hint">{t('Preparing the QR scanner…')}</p>}>
                <BusQrScanner onBusScanned={handleBusScanned} />
              </Suspense>
              {boardingLoading && <p className="auth-message" role="status">{t('Checking the bus and active journey…')}</p>}
              {boardingError && <p className="auth-message error" role="alert">{t(boardingError)}</p>}
              {boardingInfo?.trip ? (
                <article className="boarding-result">
                  <div className="boarding-result-status"><i /> {t('Active trip found')}</div>
                  <div className="boarding-result-bus">
                    <span>{t('BUS')}</span><strong>{boardingInfo.bus.registrationNumber}</strong>
                  </div>
                  <div className="boarding-result-route">
                    <span>{t('ROUTE')} {boardingInfo.trip.routeCode} · {boardingInfo.trip.direction}</span>
                    <strong>{boardingInfo.trip.routeName}</strong>
                    <small>{boardingInfo.trip.description}</small>
                  </div>
                  <div className="boarding-stop">
                    <span>{t('BOARDING STOP')}</span>
                    <strong>{boardingInfo.trip.boardingStop || t('Awaiting conductor stop update')}</strong>
                    {boardingInfo.trip.boardingStopSequence !== null && <small>{t('Stop {sequence}', { sequence: boardingInfo.trip.boardingStopSequence })}</small>}
                  </div>
                  {boardingInfo.bookingToken && boardingInfo.trip.destinations?.length > 0 ? (
                    <form className="fare-estimate-panel" onSubmit={handleFareQuote}>
                      <div>
                        <p className="eyebrow">{t('FARE ESTIMATE')}</p>
                        <h3>{t('Choose your destination')}</h3>
                        <p className="fare-estimate-description">{t('The server calculates the estimate from this trip, its current stop, the fare chart, and your verified pass status.')}</p>
                      </div>
                      <label className="fare-destination-field" htmlFor="fare-destination">
                        {t('Destination stop')}
                        <select
                          id="fare-destination"
                          value={destinationSequence}
                          onChange={(event) => { setDestinationSequence(event.target.value); setFareQuote(null); }}
                          required
                        >
                          {boardingInfo.trip.destinations.map((stop) => (
                            <option value={stop.sequence} key={stop.sequence}>{t('Stop {sequence}', { sequence: stop.sequence })}: {stop.name}</option>
                          ))}
                        </select>
                      </label>
                      <fieldset className="fare-passenger-counts">
                        <legend>{t('Passengers in each category')}</legend>
                        {PASSENGER_CATEGORIES.filter(({ key }) => !['shakti', 'senior_citizen'].includes(key) || passenger.verifiedConcessions?.includes(key)).map(({ key, label }) => (
                          <label className="fare-count-row" htmlFor={`fare-count-${key}`} key={key}>
                            <span>{t(label)}</span>
                            <input
                              id={`fare-count-${key}`}
                              type="number"
                              min="0"
                              max={['shakti', 'senior_citizen'].includes(key) ? 1 : 50}
                              step="1"
                              inputMode="numeric"
                              value={passengerCounts[key]}
                              onChange={(event) => {
                                setPassengerCounts((counts) => ({ ...counts, [key]: event.target.value }));
                                setFareQuote(null);
                              }}
                              aria-label={`${t(label)} ${t('passenger count')}`}
                            />
                          </label>
                        ))}
                      </fieldset>
                      <p className="fare-pass-note">
                        {passenger.hasValidStudentPass
                          ? t('Your verified pass can cover one student in this estimate. Additional students are charged the adult fare.')
                          : t('No current verified student pass is linked to this account; student passengers are estimated at the adult fare.')}
                      </p>
                      {fareQuoteError && <p className="auth-message error" role="alert">{t(fareQuoteError)}</p>}
                      <button
                        className="button button-primary fare-quote-button"
                        type="submit"
                        disabled={fareQuoteLoading || !destinationSequence || !PASSENGER_CATEGORIES.some(({ key }) => Number(passengerCounts[key]) > 0)}
                      >
                        {fareQuoteLoading ? t('Calculating…') : t('Get fare estimate')}
                      </button>
                      {fareQuote && (
                        <article className="fare-quote-result">
                          <div className="fare-quote-heading">
                            <div><span>{t('ESTIMATED FARE')}</span><strong>{formatCurrency(fareQuote.fare.total, fareQuote.fare.currency, language === 'kn' ? 'kn-IN' : 'en-IN')}</strong></div>
                            <small>{t('{stages} fare stages · about {distance} km', { stages: fareQuote.fare.chargeableStages, distance: fareQuote.fare.estimatedDistanceKm })}</small>
                          </div>
                          <p className="fare-quote-journey">{fareQuote.boardingStop.name} <span aria-hidden="true">→</span> {fareQuote.destinationStop.name}</p>
                          <ul className="fare-quote-lines">
                            {fareQuote.fare.lineItems.map((item) => {
                              const label = PASSENGER_CATEGORIES.find((category) => category.key === item.category)?.label || item.category;
                              const detail = item.category === 'student'
                                ? t('{covered} pass-covered · {billable} charged at adult rate', { covered: item.verifiedPassCount, billable: item.billableCount })
                                : t('{count} passengers', { count: item.count });
                              return (
                                <li key={item.category}>
                                  <span><strong>{t(label)}</strong><small>{detail}</small>{item.uncoveredFrom && <small>{t("Additional fare from {stop}", { stop: item.uncoveredFrom })}</small>}</span>
                                  <b>{formatCurrency(item.subtotal, fareQuote.fare.currency, language === 'kn' ? 'kn-IN' : 'en-IN')}</b>
                                </li>
                              );
                            })}
                          </ul>
                          <p className="fare-quote-source">{fareQuote.fareSchedule.sourceLabel}. {t(fareQuote.fare.distanceSource === 'coordinate_haversine_estimate'
                            ? 'Distance is an estimate from the stop coordinates.'
                            : fareQuote.fare.distanceSource === 'stop_interval_fallback'
                              ? 'Estimate uses the demo rule of 3 stop intervals per 2 km stage because route distances are missing.'
                              : 'Fare uses the configured route distance.')}</p>
                          <p className="ticket-create-note">{paymentConfig?.required && fareQuote.fare.total > 0
                            ? t('Razorpay test checkout is required before this ticket can be issued.')
                            : t('Demo confirmation records a ticket without collecting payment.')}</p>
                          {paymentConfig?.required && !paymentConfig.enabled && fareQuote.fare.total > 0 && (
                            <p className="auth-message error" role="alert">{t(paymentConfig.message || 'Razorpay test keys are not configured.')}</p>
                          )}
                          {ticketIssueError && <p className="auth-message error" role="alert">{t(ticketIssueError)}</p>}
                          <button
                            className="button button-primary fare-quote-button"
                            type="button"
                            onClick={handleIssueTicket}
                            disabled={ticketIssueLoading || paymentConfigLoading || !paymentConfig || (paymentConfig.required && !paymentConfig.enabled && fareQuote.fare.total > 0)}
                          >
                            {ticketIssueLoading
                              ? t(paymentConfig?.required && fareQuote.fare.total > 0 ? 'Waiting for payment…' : 'Creating ticket…')
                              : paymentConfig?.required && fareQuote.fare.total > 0
                                ? t('Pay and issue ticket')
                                : t('Confirm and issue demo ticket')}
                          </button>
                        </article>
                      )}
                    </form>
                  ) : (
                    <p className="boarding-status-message">{t('No destination is available until the conductor sets the current stop.')}</p>
                  )}
                </article>
              ) : boardingInfo ? (
                <article className="boarding-result boarding-no-trip">
                  <div className="boarding-result-bus"><span>{t('BUS')}</span><strong>{boardingInfo.bus.registrationNumber}</strong></div>
                  <p>{t('This bus is registered, but it has no active trip right now. Check with the conductor before boarding.')}</p>
                </article>
              ) : null}
            </section>}

            {passengerSection === 'passes' && <section className="regular-pass-panel" aria-labelledby="regular-pass-title">
              <div className="pass-section-heading">
                <p className="eyebrow">{t('TRAVEL PASSES')}</p>
                <h2 id="regular-pass-title">{t('BMTC pass options')}</h2>
                <p>{t('Choose a pass by service type and travel period.')}</p>
                {paymentConfig && <p>{t(paymentConfig.required ? 'Razorpay test checkout. No real money is collected.' : 'Demo issuance only. No payment is collected; the server sets the pass price and validity dates.')}</p>}
                {paymentConfig?.required && !paymentConfig.enabled && <p className="auth-message error" role="alert">{t(paymentConfig.message || 'Checkout is unavailable.')}</p>}
              </div>
              {passCatalog?.options.some((option) => option.requiresSeniorVerification) && (
                <section className="senior-verification-panel" aria-labelledby="senior-verification-title">
                  <h3 id="senior-verification-title">{t('Senior-citizen pass eligibility')}</h3>
                  {passenger.verifiedConcessions?.includes('senior_citizen')
                    ? <p>{t('Senior-citizen eligibility verified.')}</p>
                    : <Link to="/passenger/verify-senior">{t('Verify senior citizen')}</Link>}
                </section>
              )}
              {passCatalogLoading && <p className="auth-hint" role="status">{t('Loading pass options…')}</p>}
              {passCatalogError && <p className="auth-message error" role="alert">{t(passCatalogError)}</p>}
              {passCatalog && (
                <>
                  <div className="regular-pass-grid">
                    {passCatalog.options.map((option) => {
                      const seniorNeedsApproval = option.requiresSeniorVerification
                        && !passenger.verifiedConcessions?.includes('senior_citizen');
                      const eligibilityBlocked = option.issueable === false || seniorNeedsApproval;
                      return (
                        <article className="regular-pass-card" key={option.code}>
                          <p className="pass-service-label">{t(option.service)}</p>
                          <h3>{t('{period} pass', { period: t(option.period) })}</h3>
                          <strong className="pass-price">{formatCurrency(option.price, passCatalog.currency, language === 'kn' ? 'kn-IN' : 'en-IN')}</strong>
                          <p>{t(option.coverage)}</p>
                          <button
                            className="button button-secondary"
                            type="button"
                            onClick={() => handleIssuePass(option)}
                            disabled={Boolean(passIssuingCode) || eligibilityBlocked || paymentConfigLoading || !paymentConfig || (paymentConfig.required && !paymentConfig.enabled)}
                          >
                            {eligibilityBlocked
                              ? t('Eligibility verification required')
                              : passIssuingCode === option.code ? t('Please wait…') : t(paymentConfig?.required ? 'Pay for pass' : 'Issue demo pass')}
                          </button>
                        </article>
                      );
                    })}
                  </div>
                </>
              )}
              {passIssueNotice && <p className="auth-message success" role="status">{t(passIssueNotice)}</p>}
              {passIssueError && <p className="auth-message error" role="alert">{t(passIssueError)}</p>}
              <section className="issued-passes" aria-labelledby="issued-passes-title">
                <div className="ticket-history-heading">
                  <div>
                    <p className="eyebrow">{t('YOUR PASSES')}</p>
                    <h3 id="issued-passes-title">{t('Issued travel passes')}</h3>
                  </div>
                  <span>{t('{count} passes', { count: commuterPasses.length })}</span>
                </div>
                {commuterPassesLoading && <p className="auth-hint" role="status">{t('Loading your travel passes…')}</p>}
                {commuterPassesError && <p className="auth-message error" role="alert">{t(commuterPassesError)}</p>}
                {!commuterPassesLoading && commuterPasses.length === 0 && <p className="ticket-history-empty">{t('Your issued passes will appear here.')}</p>}
                <div className="issued-pass-list">
                  {commuterPasses.map((pass) => (
                    <article className="issued-pass-card" key={pass.publicId}>
                      <div className="issued-pass-details">
                        <span className={`ticket-status ticket-status-${pass.status}`}>{t(pass.status)}</span>
                        <h4>{t('{period} pass', { period: t(pass.period) })} · {t(pass.service)}</h4>
                        <p>{t(pass.coverage)}</p>
                        <p>{t('Valid {from} to {until}', {
                          from: formatPassDate(pass.validFrom, language === 'kn' ? 'kn-IN' : 'en-IN'),
                          until: formatPassDate(pass.validUntil, language === 'kn' ? 'kn-IN' : 'en-IN'),
                        })}</p>
                        <strong>{formatCurrency(pass.fare.amount, pass.fare.currency, language === 'kn' ? 'kn-IN' : 'en-IN')}</strong>
                        <small>{t(pass.paymentStatus === 'paid' ? 'Paid via Razorpay test checkout' : 'No payment was taken for this demo pass.')}</small>
                      </div>
                      {pass.status === 'active' ? (
                        <TicketQrCode
                          value={pass.qrValue}
                          reference={pass.publicId.slice(0, 8)}
                          purpose="commuter-pass"
                          caption={t('Show this QR to the conductor. They will check the pass dates, bus service, and route coverage.')}
                        />
                      ) : (
                        <p className="used-ticket-note">{t('This pass is no longer active.')}</p>
                      )}
                    </article>
                  ))}
                </div>
              </section>
            </section>}

            {passengerSection === 'student-pass' && <section className="student-pass-section" aria-labelledby="student-pass-section-title"><StudentApplication inline/>
              <div className="pass-section-heading">
                <p className="eyebrow">{t('STUDENT PASS')}</p>
                <h2 id="student-pass-section-title">{t('Your student pass')}</h2>
              </div>
              <div className="coming-next">
                <span className={studentPass ? 'coming-dot pass-verified' : 'coming-dot'} />
                <span>
                  <strong>{t(studentPass ? 'Student pass verified' : 'No verified student pass linked')}</strong>
                  <small>{t('Pass status is checked by the backend.')}</small>
                </span>
              </div>
              {studentPassLoading && <p className="auth-hint" role="status">{t('Loading your student pass QR…')}</p>}
              {studentPassError && <p className="auth-message error" role="alert">{t(studentPassError)}</p>}
              {studentPassNotice && <p className="auth-message success" role="status">{t(studentPassNotice)}</p>}
              {studentPass ? (
                <article className="student-pass-panel" aria-labelledby="student-pass-title">
                  <div>
                    <p className="eyebrow">{t('DIGITAL STUDENT PASS')}</p>
                    <h3 id="student-pass-title">{t('Show this QR to the conductor')}</h3>
                    <p className="student-pass-route">{t('Valid on route {routeCode}', { routeCode: studentPass.routeCode })} · {studentPass.direction}</p>
                    <p className="student-pass-validity">{studentPass.routeName} · {t('Starting point')}: {studentPass.startingPoint} · {t('Valid until {date}', { date: new Date(studentPass.validUntil).toLocaleDateString(language === 'kn' ? 'kn-IN' : 'en-IN') })}</p>
                  </div>
                  <TicketQrCode
                    value={studentPass.qrValue}
                    reference={studentPass.passNumber}
                    purpose="student-pass"
                    caption={t('The conductor checks this pass route and starting point.')}
                  />
                </article>
              ) : !studentPassLoading && passenger.hasValidStudentPass ? (
                <p className="auth-message error" role="status">{t('Your verified pass is missing a route assignment. Contact the administrator.')}</p>
              ) : !studentPassLoading && (
                <details className="existing-student-pass"><summary>{t('Already have a pass? Link it here')}</summary>
                <form className="student-pass-link-form" onSubmit={handleLinkStudentPass}>
                  <label htmlFor="student-pass-number">
                    {t('Student pass number')}
                    <input
                      id="student-pass-number"
                      name="passNumber"
                      type="text"
                      autoComplete="off"
                      autoCapitalize="characters"
                      maxLength={40}
                      required
                      value={studentPassNumber}
                      onChange={(event) => setStudentPassNumber(event.target.value)}
                    />
                  </label>
                  <label htmlFor="student-pass-key">
                    {t('One-time activation key')}
                    <PasswordInput
                      id="student-pass-key"
                      name="activationKey"
                      autoComplete="off"
                      maxLength={64}
                      required
                      value={studentPassActivationKey}
                      onChange={(event) => setStudentPassActivationKey(event.target.value)}
                    />
                  </label>
                  <p className="auth-hint">{t('The activation key can be used once and is never included in the pass QR.')}</p>
                  <button className="button button-primary auth-submit" type="submit" disabled={studentPassLinking}>
                    {studentPassLinking ? t('Verifying pass…') : t('Link and verify pass')}
                  </button>
                </form></details>
              )}
            </section>}

            {passengerSection === 'tickets' && <section className="ticket-history" aria-labelledby="ticket-history-title">
              <div className="ticket-history-heading">
                <div>
                  <p className="eyebrow">{t('TICKET HISTORY')}</p>
                  <h2 id="ticket-history-title">{t('Your tickets')}</h2>
                </div>
                <div className="ticket-history-actions">
                  <span>{t('{count} tickets', { count: ticketHistory.length })}</span>
                  <button className="ticket-refresh-button" type="button" onClick={handleRefreshTicketHistory} disabled={ticketHistoryLoading}>{t('Refresh')}</button>
                </div>
              </div>
              {ticketHistoryLoading && <p className="auth-hint" role="status">{t('Loading your tickets…')}</p>}
              {ticketHistoryError && <p className="auth-message error" role="alert">{t(ticketHistoryError)}</p>}
              {!ticketHistoryLoading && (
                <>
                  {[{ title: 'Active tickets', tickets: activeTickets }, { title: 'Used tickets', tickets: usedTickets }, { title: 'Expired or cancelled tickets', tickets: otherTickets }].map(({ title, tickets }) => (
                    <section className="ticket-status-group" key={title} aria-label={t(title)}>
                      <h3>{t(title)} <span>{tickets.length}</span></h3>
                      {tickets.length === 0 ? (
                        <p className="ticket-history-empty">{t(title === 'Active tickets' ? 'No active tickets.' : title === 'Used tickets' ? 'No used tickets.' : 'No expired or cancelled tickets.')}</p>
                      ) : (
                        <div className="ticket-history-list" aria-label={t('Select a ticket to view details')}>
                          {tickets.map((ticket) => (
                            <button
                              className={activeTicket?.publicId === ticket.publicId ? 'ticket-history-item selected' : 'ticket-history-item'}
                              type="button"
                              key={ticket.publicId}
                              onClick={() => setActiveTicket(ticket)}
                            >
                              <span><strong>{ticket.reference} · {t(ticket.status)}</strong><small>{ticket.boardingStop.name} → {ticket.destinationStop.name}</small></span>
                              <b>{formatCurrency(ticket.fare.total, ticket.fare.currency, language === 'kn' ? 'kn-IN' : 'en-IN')}</b>
                            </button>
                          ))}
                        </div>
                      )}
                    </section>
                  ))}
                  {activeTicket && <PassengerTicketCard ticket={activeTicket} />}
                  {ticketHistory.length === 0 && <p className="ticket-history-empty">{t('Your confirmed demo tickets will appear here.')}</p>}
                </>
              )}
            </section>}
            {message && <p className={`auth-message ${messageType}`} role="status">{t(message)}</p>}
            {!['home', 'scan'].includes(passengerSection) && <button className="button button-secondary auth-submit" type="button" onClick={handleSignOut}>{t('Sign out')}</button>}
          </div>
        ) : (
          <>
            <h1>{mode === 'register' ? <>{t('Create your')}<br /><span>{t('passenger account.')}</span></> : <>{t('Welcome')}<br /><span>{t('aboard.')}</span></>}</h1>
            <p className="portal-description">{t('Sign in or create an account to estimate your fare and create a demo digital ticket.')}</p>

            <div className="auth-switch" role="tablist" aria-label={t('Passenger account options')}>
              <button className={mode === 'login' ? 'selected' : ''} type="button" role="tab" aria-selected={mode === 'login'} onClick={() => { setMode('login'); setMessage(''); }}>{t('Sign in')}</button>
              <button className={mode === 'register' ? 'selected' : ''} type="button" role="tab" aria-selected={mode === 'register'} onClick={() => { setMode('register'); setMessage(''); }}>{t('Create account')}</button>
            </div>

            <form className="auth-form" onSubmit={handleSubmit}>
              {mode === 'register' && (
                <label htmlFor="passenger-name">
                  {t('Full name')}
                  <input id="passenger-name" name="fullName" type="text" autoComplete="name" minLength={2} maxLength={100} required value={fullName} onChange={(event) => setFullName(event.target.value)} />
                </label>
              )}
              <label htmlFor="passenger-email">
                {t('Email address')}
                <input id="passenger-email" name="email" type="email" autoComplete="email" maxLength={254} required value={email} onChange={(event) => setEmail(event.target.value)} />
              </label>
              <label htmlFor="passenger-password">
                {t('Password')}
                <PasswordInput id="passenger-password" name="password" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} minLength={8} maxLength={72} required value={password} onChange={(event) => setPassword(event.target.value)} />
              </label>
              {mode === 'register' && <p className="auth-hint">{t('Use at least 8 characters. A student fare benefit requires a separately verified pass.')}</p>}
              {message && <p className={`auth-message ${messageType}`} role={messageType === 'error' ? 'alert' : 'status'}>{t(message)}</p>}
              <button className="button button-primary auth-submit" type="submit" disabled={busy}>
                {busy ? t('Please wait…') : mode === 'register' ? t('Create account') : t('Sign in')}
                {!busy && <span aria-hidden="true">→</span>}
              </button>
            </form>
          </>
        )}
      </div>
    </section>
  );
}



