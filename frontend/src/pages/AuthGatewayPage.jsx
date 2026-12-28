import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../services/api.js';
import { useLanguage } from '../context/LanguageContext.jsx';
import PasswordInput from '../components/PasswordInput.jsx';
import smallScene from '../assets/city-small.webp';
import busScene from '../assets/bengaluru-bus.webp';
import './AuthGatewayPage.css';

const roles = ['passenger', 'conductor', 'admin'];

export default function AuthGatewayPage() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [website, setWebsite] = useState('');
  function validContact(value) {
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) || /^(?:0|\+?91)?[6-9]\d{9}$/.test(value.replace(/[ ()-]/g, ''))) return true;
    setMessage('Enter a valid email or Indian mobile number.');
    setMessageType('error');
    return false;
  }
  const [role, setRole] = useState('passenger');
  const [passengerMode, setPassengerMode] = useState('login');
  const [passengerLoginMode, setPassengerLoginMode] = useState('password');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [registrationStage, setRegistrationStage] = useState('contacts');
  const [registrationOtp, setRegistrationOtp] = useState({ email: '' });
  const [registrationDemoCodes, setRegistrationDemoCodes] = useState({ email: '' });
  const [registrationOtpRequested, setRegistrationOtpRequested] = useState({ email: false });
  const [registrationTokens, setRegistrationTokens] = useState({ email: '' });
  const [conductorId, setConductorId] = useState('');
  const [adminId, setAdminId] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [demoOtp, setDemoOtp] = useState('');
  const [otpRequested, setOtpRequested] = useState(false);
  const [resetOtp, setResetOtp] = useState('');
  const [resetDemoOtp, setResetDemoOtp] = useState('');
  const [resetOtpRequested, setResetOtpRequested] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [messageType, setMessageType] = useState('error');

  function selectRole(nextRole) {
    setRole(nextRole);
    setMessage('');
    setDemoOtp('');
    setOtp('');
    setOtpRequested(false);
  }

  async function handlePassengerSubmit(event) {
    event.preventDefault();
    if (passengerMode !== 'register' && !validContact(loginIdentifier)) return;
    if (passengerMode === 'register' && registrationStage === 'contacts') {
      if (!registrationTokens.email) {
        setMessage('Verify your email address to continue.');
        setMessageType('error');
        return;
      }
      if (mobileNumber.trim() && !/^(?:0|\+?91)?[6-9]\d{9}$/.test(mobileNumber.replace(/[ ()-]/g, ''))) {
        setMessage('Enter a valid 10-digit Indian mobile number.');
        setMessageType('error');
        return;
      }
      setRegistrationStage('password');
      setMessage('Contact details verified. Create a password for your account.');
      setMessageType('success');
      return;
    }
    if ((passengerMode === 'register' || passengerMode === 'forgot') && password !== confirmPassword) {
      setMessage('Passwords do not match.');
      setMessageType('error');
      return;
    }

    setBusy(true);
    setMessage('');
    setDemoOtp('');

    try {
      if (passengerMode === 'register') {
        await api.post('/auth/register', {
          fullName,
          email,
          mobileNumber: mobileNumber.trim(),
          password,
          confirmPassword,
          emailVerificationToken: registrationTokens.email,
        });
      } else if (passengerMode === 'forgot') {
        await api.post('/auth/password-reset/confirm', {
          identifier: loginIdentifier,
          otp: resetOtp,
          password,
          confirmPassword,
        });
        setPassengerMode('login');
        setPassword('');
        setConfirmPassword('');
        setResetOtp('');
        setResetOtpRequested(false);
        setResetDemoOtp('');
        setMessage('Password changed. Sign in with your new password.');
        setMessageType('success');
        return;
      } else if (passengerLoginMode === 'otp') {
        await api.post('/auth/otp/verify', { identifier: loginIdentifier, otp });
      } else {
        await api.post('/auth/login', { identifier: loginIdentifier, password });
      }
      navigate('/passenger', { replace: true });
    } catch (error) {
      setMessage(error.response?.data?.message || t('Could not connect to the ticketing service. Make sure the backend and MySQL are running.'));
      setMessageType('error');
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestOtp() {
    if (!loginIdentifier.includes('@') || !validContact(loginIdentifier)) return;
    setBusy(true);
    setMessage('');
    setDemoOtp('');
    try {
      const { data } = await api.post('/auth/otp/request', { identifier: loginIdentifier });
      setOtpRequested(true);
      setPassengerLoginMode('otp');
      setDemoOtp(data.demoCode || '');
      setMessage(data.message || 'If an active passenger account uses that email or mobile number, a local demo code is available.');
      setMessageType('success');
    } catch (error) {
      setMessage(error.response?.data?.message || t('Could not request a sign-in code. Check the number and try again.'));
      setMessageType('error');
    } finally {
      setBusy(false);
    }
  }

  async function requestRegistrationOtp() {
    const identifier = email;
    if (!validContact(identifier)) return;
    if (fullName.trim().length < 2 || !identifier.includes('@')) {
      setMessage('Enter your full name and a valid email.');
      setMessageType('error');
      return;
    }
    setBusy(true);
    setMessage('');
    setRegistrationDemoCodes((current) => ({ ...current, email: '' }));
    try {
      const purpose = 'email_verification';
      const { data } = await api.post('/auth/otp/registration/request', { identifier, purpose, website });
      setRegistrationOtpRequested((current) => ({ ...current, email: true }));
      setRegistrationTokens((current) => ({ ...current, email: '' }));
      setRegistrationDemoCodes((current) => ({ ...current, email: data.demoCode || '' }));
      setMessage(data.message || 'A local demo verification code is available.');
      setMessageType('success');
    } catch (error) {
      setMessage(error.response?.data?.message || t('Could not request a verification code. Check the details and try again.'));
      setMessageType('error');
    } finally {
      setBusy(false);
    }
  }

  async function verifyRegistrationOtp() {
    const identifier = email;
    const code = registrationOtp.email;
    if (!code || code.length !== 6) return;
    setBusy(true);
    setMessage('');
    try {
      const purpose = 'email_verification';
      const { data } = await api.post('/auth/otp/registration/verify', { identifier, purpose, otp: code });
      setRegistrationTokens((current) => ({ ...current, email: data.verificationToken }));
      setRegistrationOtpRequested((current) => ({ ...current, email: false }));
      setRegistrationDemoCodes((current) => ({ ...current, email: '' }));
      setMessage('Email verified.');
      setMessageType('success');
    } catch (error) {
      setMessage(error.response?.data?.message || t('The verification code is invalid or expired. Request a new code.'));
      setMessageType('error');
    } finally {
      setBusy(false);
    }
  }

  async function requestPasswordResetOtp() {
    if (!validContact(loginIdentifier)) return;
    if (!loginIdentifier.trim()) return;
    setBusy(true);
    setMessage('');
    setResetDemoOtp('');
    try {
      const { data } = await api.post('/auth/password-reset/request', { identifier: loginIdentifier });
      setResetOtpRequested(true);
      setResetOtp('');
      setResetDemoOtp(data.demoCode || '');
      setMessage(data.message || 'If an active account uses that contact, a local demo reset code is available.');
      setMessageType('success');
    } catch (error) {
      setMessage(error.response?.data?.message || t('Could not request a password reset code. Check the email or mobile number.'));
      setMessageType('error');
    } finally {
      setBusy(false);
    }
  }

  async function handleConductorSubmit(event) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      await api.post('/conductor/auth/login', { identifier: conductorId, password });
      navigate('/conductor', { replace: true });
    } catch (error) {
      setMessage(error.response?.data?.message || t('Could not connect to the ticketing service. Make sure the backend and MySQL are running.'));
      setMessageType('error');
    } finally {
      setBusy(false);
    }
  }

  async function handleAdminSubmit(event) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      await api.post('/admin/auth/login', { id: adminId, password: adminPassword });
      setAdminPassword('');
      navigate('/admin', { replace: true });
    } catch (error) {
      setMessage(error.response?.data?.message || t('Could not connect to the ticketing service. Make sure the backend and MySQL are running.'));
      setMessageType('error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="gateway-screen" aria-labelledby="gateway-title">
      <div className="gateway-city">
        <picture>
          <source media="(max-width: 780px)" srcSet="data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=" />
          <img src={busScene} srcSet={smallScene + ' 740w, ' + busScene + ' 1422w'} sizes="53vw" alt={t('Bengaluru city bus')} width="1422" height="1106" />
        </picture>
      </div>
      <div className="gateway-card">
        <div className="gateway-heading">
          <p className="gateway-kicker">BMTC · {t('Digital Ticketing')}</p>
          <h1 id="gateway-title">{t('Sign in to continue')}</h1>
          <p>{t('Choose your account type to sign in.')}</p>
        </div>

        <div className="gateway-roles" role="tablist" aria-label={t('Choose account type')}>
          {roles.map((item) => (
            <button
              className={role === item ? 'selected' : ''}
              type="button"
              role="tab"
              aria-selected={role === item}
              key={item}
              onClick={() => selectRole(item)}
            >
              {t(item === 'passenger' ? 'Passenger' : item === 'conductor' ? 'Conductor' : 'Admin')}
            </button>
          ))}
        </div>

        {role === 'passenger' && (
          <section className="gateway-panel" aria-label={t('Passenger sign in')}>
            <div className="gateway-form-heading">
              <h2>{t(passengerMode === 'login' ? 'Passenger sign in' : passengerMode === 'register' ? 'Create passenger account' : 'Reset passenger password')}</h2>
              <button className="gateway-text-button" type="button" onClick={() => {
                setPassengerMode(passengerMode === 'login' ? 'register' : 'login');
                setPassengerLoginMode('password');
                setRegistrationStage('contacts');
                setRegistrationOtp({ email: '' });
                setRegistrationDemoCodes({ email: '' });
                setRegistrationOtpRequested({ email: false });
                setRegistrationTokens({ email: '' });
                setResetOtpRequested(false);
                setMessage('');
                setPassword('');
                setConfirmPassword('');
              }}>
                {t(passengerMode === 'login' ? 'Sign up' : 'Back to sign in')}
              </button>
            </div>

            <form className="gateway-form" onSubmit={handlePassengerSubmit}>
              {passengerMode === 'register' && registrationStage === 'contacts' && (
                <p className="gateway-registration-note">{t('Verify email')}</p>
              )}
              {passengerMode === 'register' && registrationStage === 'contacts' && (
                <>
                <label className="form-trap" aria-hidden="true">Website<input tabIndex={-1} autoComplete="off" value={website} onChange={e => setWebsite(e.target.value)} /></label>
                <label>{t('Full name')}
                  <input autoComplete="name" value={fullName} onChange={(event) => setFullName(event.target.value)} minLength={2} maxLength={100} required />
                </label>
                </>
              )}
              {passengerMode === 'login' && (
                <label>{t('Email or mobile number')}
                  <div className="gateway-inline-field">
                    <input type="text" autoComplete="username" maxLength={254} placeholder={t('Email or mobile number')} value={loginIdentifier} onChange={(event) => { setLoginIdentifier(event.target.value); setOtpRequested(false); setDemoOtp(''); setOtp(''); setPassengerLoginMode('password'); setMessage(''); }} required />
                    {loginIdentifier.includes('@') && <button className="gateway-inline-action" type="button" onClick={handleRequestOtp} disabled={busy || !loginIdentifier.trim()}>
                      {otpRequested ? t('Send again') : t('Get OTP')}
                    </button>}
                  </div>
                </label>
              )}
              {passengerMode === 'register' && registrationStage === 'contacts' && (
                <label>{t('Email address')}
                  <div className="gateway-inline-field">
                    <input type="email" autoComplete="email" value={email} onChange={(event) => {
                      setEmail(event.target.value);
                      setRegistrationOtp((current) => ({ ...current, email: '' }));
                      setRegistrationDemoCodes((current) => ({ ...current, email: '' }));
                      setRegistrationOtpRequested((current) => ({ ...current, email: false }));
                      setRegistrationTokens((current) => ({ ...current, email: '' }));
                    }} maxLength={254} required />
                    <button className="gateway-inline-action" type="button" onClick={() => requestRegistrationOtp()} disabled={busy || Boolean(registrationTokens.email) || !email.trim()}>
                      {registrationTokens.email ? t('Verified') : registrationOtpRequested.email ? t('Send again') : t('Get OTP')}
                    </button>
                  </div>
                </label>
              )}
              {passengerMode === 'register' && registrationStage === 'contacts' && registrationOtpRequested.email && !registrationTokens.email && (
                <div className="gateway-verification-row">
                  <div className="gateway-inline-field">
                    <input aria-label={t('Email verification code')} type="text" inputMode="numeric" autoComplete="one-time-code" placeholder={t('Email verification code')} value={registrationOtp.email} onChange={(event) => setRegistrationOtp((current) => ({ ...current, email: event.target.value.replace(/\D/g, '').slice(0, 6) }))} pattern="\d{6}" maxLength={6} />
                    <button className="gateway-inline-action" type="button" onClick={() => verifyRegistrationOtp()} disabled={busy || registrationOtp.email.length !== 6}>{t('Verify')}</button>
                  </div>
                  {registrationDemoCodes.email && <p className="gateway-demo-code">{t('Local demo code')}: <strong>{registrationDemoCodes.email}</strong></p>}
                </div>
              )}
              {passengerMode === 'register' && registrationStage === 'contacts' && (
                <label>{t('Mobile number (optional)')}
                  <input type="tel" name="mobileNumber" autoComplete="tel" maxLength={20}
                    value={mobileNumber} onChange={event => setMobileNumber(event.target.value)}/>
                </label>
              )}
              {passengerMode === 'register' && registrationStage === 'password' && (
                <>
                  <p className="gateway-registration-note">{t('Email verified.')}</p>
                  <label>{t('Password')}
                    <PasswordInput autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} maxLength={72} required />
                  </label>
                  <label>{t('Confirm password')}
                    <PasswordInput autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={8} maxLength={72} required />
                  </label>
                  <button className="gateway-text-button gateway-password-link" type="button" onClick={() => { setRegistrationStage('contacts'); setMessage(''); }}>{t('Back')}</button>
                </>
              )}
              {passengerMode === 'login' && passengerLoginMode === 'password' && (
                <label>{t('Password')}
                  <PasswordInput autoComplete="current-password" placeholder={t('Enter password')} value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} maxLength={72} required />
                </label>
              )}
              {passengerMode === 'login' && passengerLoginMode === 'otp' && otpRequested && (
                <>
                  <label>{t('6-digit one-time code')}
                    <input type="text" inputMode="numeric" autoComplete="one-time-code" value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))} pattern="\d{6}" maxLength={6} required />
                  </label>
                  {demoOtp && <p className="gateway-demo-code">{t('Local demo code')}: <strong>{demoOtp}</strong></p>}
                  <button className="gateway-text-button gateway-password-link" type="button" onClick={() => { setPassengerLoginMode('password'); setOtpRequested(false); setOtp(''); setDemoOtp(''); setMessage(''); }}>{t('Use password instead')}</button>
                </>
              )}
              {passengerMode === 'login' && passengerLoginMode === 'password' && (!loginIdentifier.trim() || loginIdentifier.includes('@')) && (
                <button className="gateway-text-button gateway-password-link" type="button" onClick={() => {
                  setPassengerMode('forgot');
                  setResetOtpRequested(false);
                  setResetDemoOtp('');
                  setResetOtp('');
                  setPassword('');
                  setConfirmPassword('');
                  setMessage('');
                }}>{t('Forgot password?')}</button>
              )}
              {passengerMode === 'forgot' && (
                <label>{t('Email address')}
                  <div className="gateway-inline-field">
                    <input type="email" autoComplete="email" maxLength={254} placeholder={t('Email address')} value={loginIdentifier} onChange={(event) => {
                      setLoginIdentifier(event.target.value);
                      setResetOtpRequested(false);
                      setResetOtp('');
                      setResetDemoOtp('');
                      setPassword('');
                      setConfirmPassword('');
                      setMessage('');
                    }} required />
                    <button className="gateway-inline-action" type="button" onClick={requestPasswordResetOtp} disabled={busy || !loginIdentifier.trim()}>
                      {resetOtpRequested ? t('Send again') : t('Get OTP')}
                    </button>
                  </div>
                </label>
              )}
              {passengerMode === 'forgot' && resetOtpRequested && (
                <>
                  {resetDemoOtp && <p className="gateway-demo-code">{t('Local demo code')}: <strong>{resetDemoOtp}</strong></p>}
                  <label>{t('6-digit reset code')}
                    <input type="text" inputMode="numeric" autoComplete="one-time-code" value={resetOtp} onChange={(event) => setResetOtp(event.target.value.replace(/\D/g, '').slice(0, 6))} pattern="\d{6}" maxLength={6} required />
                  </label>
                  <label>{t('New password')}
                    <PasswordInput autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} maxLength={72} required />
                  </label>
                  <label>{t('Confirm new password')}
                    <PasswordInput autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={8} maxLength={72} required />
                  </label>
                </>
              )}
              {message && role === 'passenger' && <p className={`gateway-message ${messageType}`} role={messageType === 'error' ? 'alert' : 'status'}>{t(message)}</p>}
              {(passengerMode === 'register' || (passengerMode === 'login' && (passengerLoginMode === 'password' || otpRequested)) || (passengerMode === 'forgot' && resetOtpRequested)) && (
                <button className="gateway-submit" type="submit" disabled={busy}>
                  {busy ? t('Please wait…') : passengerMode === 'register' ? registrationStage === 'contacts' ? t('Continue') : t('Create account') : passengerMode === 'forgot' ? t('Change password') : passengerLoginMode === 'otp' ? t('Verify and sign in') : t('Sign in to book')}
                </button>
              )}
            </form>
          </section>
        )}

        {role === 'conductor' && (
          <section className="gateway-panel" aria-label={t('Conductor sign in')}>
            <div className="gateway-form-heading">
              <h2>{t('Conductor sign in')}</h2>
            </div>
            <form className="gateway-form" onSubmit={handleConductorSubmit}>
              <label>{t('Conductor ID')}
                <input autoComplete="username" value={conductorId} onChange={(event) => setConductorId(event.target.value)} maxLength={40} required />
              </label>
              <label>{t('Password')}
                <PasswordInput autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} maxLength={72} required />
              </label>
              {message && role === 'conductor' && <p className={`gateway-message ${messageType}`} role={messageType === 'error' ? 'alert' : 'status'}>{t(message)}</p>}
              <button className="gateway-submit" type="submit" disabled={busy}>
                {busy ? t('Please wait…') : t('Sign in')}
              </button>
            </form>
          </section>
        )}

        {role === 'admin' && (
          <section className="gateway-panel gateway-admin-panel" aria-label={t('Admin route access')}>
            <div className="gateway-form-heading"><h2>{t('Admin sign in')}</h2></div>
            <form className="gateway-form" onSubmit={handleAdminSubmit}>
              <label>{t('Admin ID')}
                <input autoComplete="username" value={adminId} onChange={(event) => setAdminId(event.target.value)} maxLength={40} required />
              </label>
              <label>{t('Password')}
                <PasswordInput autoComplete="current-password" value={adminPassword} onChange={(event) => setAdminPassword(event.target.value)} minLength={12} maxLength={72} required />
              </label>
              {message && role === 'admin' && <p className={`gateway-message ${messageType}`} role={messageType === 'error' ? 'alert' : 'status'}>{t(message)}</p>}
              <button className="gateway-submit" type="submit" disabled={busy}>
                {busy ? t('Please wait…') : t('Sign in as admin')}
              </button>
            </form>
          </section>
        )}
      </div>
    </section>
  );
}


