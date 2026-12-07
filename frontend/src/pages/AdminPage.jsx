import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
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
    if (values.stops !== undefined) values.stops = values.stops.split(/\r?\n/).map(stop => stop.trim()).filter(Boolean);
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
  return <form className="admin-create-card" onSubmit={submit}>
    <h2>{t(title)}</h2>
    <fieldset disabled={busy}>{children}</fieldset>
    {error && <p className="admin-error" role="alert">{t(error)}</p>}
    <Link className="button button-secondary" to="/admin/bus-qrs">{t('View bus QR codes')}</Link>
    {message && <p className="admin-success" role="status">{t(message)}</p>}
    <button type="submit" className="button button-primary" disabled={busy}>{t(busy ? 'Saving…' : title)}</button>
  </form>;
}

export default function AdminPage() {
  const { t } = useLanguage();
  const [admin, setAdmin] = useState(null);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState('');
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
  if (checking) return <section className="admin-page page-width"><p role="status">{t('Checking admin session…')}</p></section>;
  if (!admin) return error
    ? <section className="admin-page page-width"><p role="alert">{t(error)}</p><Link to="/">{t('Back to sign in')}</Link></section>
    : <Navigate to="/" replace />;
  return <section className="admin-page page-width">
    <div className="admin-portal-heading">
      <h1>{t('Admin portal')}</h1>
      <button className="button button-secondary" onClick={signOut} disabled={signingOut}>{t(signingOut ? 'Please wait…' : 'Sign out')}</button>
    </div>
    {error && <p className="admin-error" role="alert">{t(error)}</p>}
    <div className="admin-create-grid">
      <CreationForm title="Add conductor" endpoint="/admin/conductors">
        <label>{t('Full name')}<input name="fullName" required minLength={2} maxLength={100} autoComplete="name" /></label>
        <label>{t('Conductor ID')}<input name="employeeNumber" required minLength={3} maxLength={40} autoComplete="off" /></label>
        <label>{t('Email address')}<input name="email" type="email" required maxLength={254} autoComplete="email" /></label>
        <label>{t('Password')}<PasswordInput name="password" required minLength={8} autoComplete="new-password" /></label>
        <label>{t('Confirm password')}<PasswordInput name="confirmPassword" required minLength={8} autoComplete="new-password" /></label>
      </CreationForm>
      <CreationForm title="Add route" endpoint="/admin/routes">
        <label>{t('Route code')}<input name="routeCode" required maxLength={32} /></label>
        <label>{t('Route name')}<input name="routeName" required maxLength={100} /></label>
        <label>{t('Route area')}<select name="areaScope" defaultValue="city"><option value="city">{t('City')}</option><option value="extended">{t('Extended')}</option></select></label>
        <label>{t('Ordered stops')}<textarea name="stops" required rows={7} maxLength={51200} aria-describedby="admin-stops-help" /></label>
        <p id="admin-stops-help" className="admin-help">{t('Enter one stop per line. Return stops are created in reverse order.')}</p>
      </CreationForm>
      <CreationForm title="Add bus" endpoint="/admin/buses">
        <label>{t('Registration number')}<input name="registrationNumber" required placeholder="KA-01-F-0000" maxLength={32} /></label>
        <label>{t('Service type')}<select name="serviceType" defaultValue="ordinary"><option value="ordinary">{t('Ordinary')}</option><option value="express">{t('Express')}</option><option value="ac">{t('AC')}</option><option value="vayu_vajra">{t('Vayu Vajra')}</option></select></label>
      </CreationForm>
    </div>
  </section>;
}
