import { useState } from 'react';
import { useLanguage } from '../context/LanguageContext.jsx';
import './PasswordInput.css';

export default function PasswordInput(props) {
  const { t } = useLanguage();
  const [visible, setVisible] = useState(false);
  return (
    <span className="password-input-shell">
      <input {...props} type={visible ? 'text' : 'password'} />
      <button
        className="password-visibility-toggle"
        type="button"
        onClick={() => setVisible((current) => !current)}
        aria-label={t(visible ? 'Hide password' : 'Show password')}
        aria-pressed={visible}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          {visible ? (
            <><path d="M3 3l18 18" /><path d="M10.6 10.6a2 2 0 002.8 2.8" /><path d="M9.9 5.2A10.7 10.7 0 0112 5c5 0 8.5 4.5 9.5 7-.4 1.1-1.4 2.6-2.9 3.9" /><path d="M6.2 6.2C3.9 7.6 2.7 9.8 2.5 12c1 2.5 4.5 7 9.5 7 1.4 0 2.6-.3 3.7-.8" /></>
          ) : (
            <><path d="M2.5 12s3.5-7 9.5-7 9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z" /><circle cx="12" cy="12" r="3" /></>
          )}
        </svg>
      </button>
    </span>
  );
}
