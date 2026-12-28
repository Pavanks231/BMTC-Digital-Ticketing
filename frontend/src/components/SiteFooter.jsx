import {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import {useLanguage} from '../context/LanguageContext.jsx';
import {origin} from '../site.mjs';

const preference = 'bmtc-analytics-v1';
function readChoice() {
  try { return localStorage.getItem(preference); } catch { return null; }
}

export default function SiteFooter() {
  const kn = useLanguage().language === 'kn';
  const [choice, setChoice] = useState(readChoice);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (choice !== 'yes' || location.origin !== origin || document.querySelector('#usage-beacon')) return;
    const script = document.createElement('script');
    script.id = 'usage-beacon';
    script.src = 'https://static.cloudflareinsights.com/beacon.min.js';
    script.defer = true;
    // Cloudflare's public site identifier, never an API credential.
    script.dataset.cfBeacon = JSON.stringify({token:'1be84af0fb894923b066279c8524341e'});
    document.head.append(script);
  }, [choice]);
  function choose(value) {
    try { localStorage.setItem(preference, value); } catch { /* session-only preference */ }
    setChoice(value);
    setEditing(false);
    if (value === 'no' && document.querySelector('#usage-beacon')) location.reload();
  }
  return <>
    <footer className="demo-footer">
      <span>{kn ? 'ಕಾಲೇಜು ಯೋಜನೆ · ಪ್ರಾತ್ಯಕ್ಷಿಕೆ' : 'College project · Demo only'}</span>
      <Link to="/privacy">{kn ? 'ಗೌಪ್ಯತಾ ನೀತಿ' : 'Privacy policy'}</Link>
      <Link to="/terms">{kn ? 'ನಿಯಮಗಳು ಮತ್ತು ಷರತ್ತುಗಳು' : 'Terms and conditions'}</Link>
      <button type="button" onClick={()=>setEditing(true)}>{kn ? 'ಕುಕೀ ಆಯ್ಕೆಗಳು' : 'Cookie settings'}</button>
    </footer>
    {(!choice || editing) && <aside className="consent-bar" aria-label={kn ? 'ಕುಕೀ ಆಯ್ಕೆಗಳು' : 'Cookie preferences'}>
      <p>{kn ? 'ಸೈನ್ ಇನ್ ಮಾಡಲು ಅಗತ್ಯ ಕುಕೀಗಳನ್ನು ಬಳಸುತ್ತೇವೆ. ಬಳಕೆ ಮತ್ತು ವೇಗ ಅಳೆಯಲು ಐಚ್ಛಿಕ ವಿಶ್ಲೇಷಣೆಗೆ ಅನುಮತಿ ನೀಡುವಿರಾ?' : 'We use essential cookies for sign-in. May we also use Cloudflare Web Analytics to measure visits and page speed?'} <Link to="/privacy">{kn ? 'ವಿವರಗಳು' : 'Details'}</Link></p>
      <div>
        <button type="button" onClick={()=>choose('no')}>{kn ? 'ಅಗತ್ಯ ಮಾತ್ರ' : 'Essential only'}</button>
        <button type="button" onClick={()=>choose('yes')}>{kn ? 'ಅನುಮತಿಸಿ' : 'Allow analytics'}</button>
      </div>
    </aside>}
  </>;
}
