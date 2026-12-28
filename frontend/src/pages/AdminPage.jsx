import { ArrowUpRight, Bus, ClipboardCheck, GraduationCap, LogOut, QrCode, Route, UserRoundPlus } from 'lucide-react';
import { PortalMenu } from '../components/PortalTools.jsx';
import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext.jsx';
import PasswordInput from '../components/PasswordInput.jsx';
import api from '../services/api.js';
import './AdminPage.css';

function CreationForm({ title, endpoint, children }) {
  const { t } = useLanguage();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    if (values.stops !== undefined) values.shaktiEligible = values.shaktiEligible === 'on';
    if (values.stops !== undefined) values.stops = values.stops.split(/\r?\n/).map(stop => stop.trim()).filter(Boolean);
    if (values.stops && (values.stops.length < 2 || values.stops.length > 200 || values.stops.some(stop => stop.length > 255))) {
      setError(t('Enter 2 to 200 stops, one per line.'));
      return;
    }
    if (values.password !== undefined && values.password !== values.confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const { data } = await api.post(endpoint, values);
      setMessage(data.message);
      form.reset();
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not save. Please try again.');
    } finally { setBusy(false); }
  }
  return <form id={endpoint.split("/").pop()} className="admin-create-card" onSubmit={submit}>
    <h2>{t(title)}</h2>
    <fieldset disabled={busy}>{children}</fieldset>
    {error && <p className="admin-error" role="alert">{t(error)}</p>}
    {message && <p className="admin-success" role="status">{t(message)}</p>}
    <button type="submit" className="button button-primary" disabled={busy}>{t(busy ? 'Saving…' : title)}</button>
  </form>;
}

const adminTaskGroups = [
  { title: 'Operations', tasks: [
    ['#conductors', 'Add conductor', UserRoundPlus],
    ['#routes', 'Add route', Route],
    ['#buses', 'Add bus', Bus],
    ['/admin/bus-qrs', 'Bus QR codes', QrCode],
  ] },
  { title: 'Application reviews', tasks: [
    ['/admin/student-applications', 'Student pass applications', GraduationCap],
    ['#concessions', 'Concession requests', ClipboardCheck],
  ] },
];

export default function AdminPage() {
  const { hash } = useLocation();
  const { t } = useLanguage();
  const [admin, setAdmin] = useState(null);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState('');
  const [concessionRequests, setConcessionRequests] = useState([]);
  const [reviewedRequests, setReviewedRequests] = useState({});
  const [reviewBusy, setReviewBusy] = useState(false);
  function loadConcessionRequests() {
    api.get('/admin/concession-requests')
      .then(({ data }) => setConcessionRequests(data.requests))
      .catch(() => setError('Could not load concession requests.'));
  }
  useEffect(() => { if (admin && hash === '#concessions' && admin.concessionReview !== false) loadConcessionRequests(); }, [admin, hash]);
  async function reviewConcession(id, approve) {
    setReviewBusy(true);
    setError('');
    try {
      await api.post(`/admin/concession-requests/${id}/review`, { approve, evidenceReviewed: reviewedRequests[id] === true });
      loadConcessionRequests();
    } catch (requestError) { setError(requestError.response?.data?.message || 'Could not review request.'); }
    finally { setReviewBusy(false); }
  }
  const [signingOut, setSigningOut] = useState(false);
  useEffect(() => {
    let current = true;
    api.get('/admin/session')
      .then(({ data }) => { if (current) setAdmin(data.admin); })
      .catch((requestError) => {
        if (current && requestError.response?.status !== 401) setError('Could not connect to the ticketing service. Make sure the backend and MySQL are running.');
      })
      .finally(() => { if (current) setChecking(false); });
    return () => { current = false; };
  }, []);
  async function signOut() {
    setSigningOut(true);
    try {
      await api.post('/admin/auth/logout');
      setAdmin(null);
    } catch { setError('Could not sign out. Please try again.'); }
    finally { setSigningOut(false); }
  }
  if (checking) return <section className="admin-page page-width"><p className="morph-loading" role="status">{t('Checking admin session…')}</p></section>;
  if (!admin) return error
    ? <section className="admin-page page-width"><p role="alert">{t(error)}</p><Link to="/">{t('Back to sign in')}</Link></section>
    : <Navigate to="/" replace />;
  return <section className="admin-page page-width">
    <PortalMenu role="admin"/>
    <div className="admin-portal-heading admin-dashboard-heading">
      <h1>{t('Admin portal')}</h1>
      <button className="button button-secondary" onClick={signOut} disabled={signingOut}><LogOut size={17} aria-hidden="true"/>{t(signingOut ? 'Please wait…' : 'Sign out')}</button>
    </div>
    {error && <p className="admin-error" role="alert">{t(error)}</p>}
    
    <nav className={hash ? 'admin-task-picker compact' : 'admin-task-picker'} aria-label={t('Admin tasks')}>
      {adminTaskGroups.map(({ title, tasks }) => (
        <section className="admin-task-group" key={title}>
          <h2>{t(title)}</h2>
          <div className="admin-task-links">
            {tasks.filter(([path]) => path !== '#concessions' || admin.concessionReview !== false).map(([path, title, Icon]) => (
              <Link key={path} to={path.startsWith('#') ? '/admin' + path : path}
                aria-current={path === hash ? 'page' : undefined}>
                <span className="admin-task-icon"><Icon size={23} aria-hidden="true"/></span>
                <span>{t(title)}</span>
                <ArrowUpRight className="admin-task-arrow" size={17} aria-hidden="true"/>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </nav>
    <div className="admin-task-content">
      {hash === '#conductors' && <CreationForm title="Add conductor" endpoint="/admin/conductors">
        <label>{t('Full name')}<input name="fullName" required minLength={2} maxLength={100} autoComplete="name" /></label>
        <label>{t('Conductor ID')}<input name="employeeNumber" required minLength={3} maxLength={40} autoComplete="off" /></label>
        <label>{t('Email address')}<input name="email" type="email" required maxLength={254} autoComplete="email" /></label>
        <label>{t('Password')}<PasswordInput name="password" required minLength={8} autoComplete="new-password" /></label>
        <label>{t('Confirm password')}<PasswordInput name="confirmPassword" required minLength={8} autoComplete="new-password" /></label>
      </CreationForm>}
      {hash === '#routes' && <CreationForm title="Add route" endpoint="/admin/routes">
        <label>{t('Route code')}<input name="routeCode" required maxLength={32} /></label>
        <label>{t('Route name')}<input name="routeName" required maxLength={100} /></label>
        <label>{t('Route area')}<select name="areaScope" defaultValue="city"><option value="city">{t('City')}</option><option value="extended">{t('Extended')}</option></select></label>
        <label><input type="checkbox" name="shaktiEligible" />{t('Confirmed Shakti-eligible route within Karnataka')}</label>
        <label>{t('Ordered stops')}<textarea name="stops" required rows={7} maxLength={51200} aria-describedby="admin-stops-help" /></label>
        <p id="admin-stops-help" className="admin-help">{t('Enter one stop per line. Return stops are created in reverse order.')}</p>
      </CreationForm>}
      {hash === '#buses' && <CreationForm title="Add bus" endpoint="/admin/buses">
        <label>{t('Registration number')}<input name="registrationNumber" pattern="KA-[0-9]{2}-[A-Z]{1,3}-[0-9]{4}" title="KA-01-F-0001" onInput={e => { e.target.value = e.target.value.toUpperCase(); }} required placeholder="KA-01-F-0000" maxLength={32} /></label>
        <label>{t('Service type')}<select name="serviceType" defaultValue="ordinary"><option value="ordinary">{t('Ordinary')}</option><option value="express">{t('Express')}</option><option value="ac">{t('AC')}</option><option value="vayu_vajra">{t('Vayu Vajra')}</option></select></label>
      </CreationForm>}
    </div>
    {hash === '#concessions' && admin.concessionReview !== false && <section className="concession-review-queue" aria-label={t('Concession requests')}>
      <h2>{t('Concession requests')}</h2>
      <button className="button button-secondary" type="button" onClick={loadConcessionRequests}>{t('Refresh')}</button>
      {concessionRequests.length === 0 && <p>{t('No pending requests.')}</p>}
      {concessionRequests.map(request => <article className="admin-create-card student-review-card" key={request.id}>
        <header>
        <h3>{request.fullName} · {request.concession === 'shakti' ? t('Shakti free ticket') : t('Senior citizen')}</h3>
        <p>{request.email} · {request.evidenceName || request.demoReference} {request.dateOfBirth && ' · ' + request.dateOfBirth} {Number.isInteger(request.age) && ' · Age ' + request.age}</p>
        </header>
        <div className="student-review-form">
        {request.hasEvidence && <details><summary>{t('View evidence')}</summary>
          <div className="student-review-documents">
          {(request.concession === 'shakti' ? ['document', 'selfie'] : ['document']).map(kind => <img
            key={kind} alt={t(kind === 'selfie' ? 'Applicant selfie' : 'Eligibility document')}
            src={api.getUri({ url: '/admin/concession-requests/' + request.id + '/evidence/' + kind })}
            loading="lazy"/>)}
          </div>
        </details>}
        <p>{t('Review the evidence and confirm eligibility before approving.')}</p>
        <label className="student-review-confirmation"><input type="checkbox" checked={Boolean(reviewedRequests[request.id])} onChange={event => setReviewedRequests(current => ({ ...current, [request.id]: event.target.checked }))} /><span>{t('I reviewed the evidence')}</span></label>
        <div className="student-review-actions">
        <button className="button button-primary" type="button" disabled={reviewBusy || !reviewedRequests[request.id]} onClick={() => reviewConcession(request.id, true)}>{t('Approve after review')}</button>
        <button className="button button-secondary" type="button" disabled={reviewBusy} onClick={() => reviewConcession(request.id, false)}>{t('Reject')}</button>
        </div>
        </div>
      </article>)}
    </section>}
  </section>;
}
