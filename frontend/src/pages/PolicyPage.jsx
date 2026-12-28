import { Link } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext.jsx';

const privacy = [
  ['Privacy Policy','ಗೌಪ್ಯತಾ ನೀತಿ'],
  ['What the demo records','ದಾಖಲಾಗುವ ಮಾಹಿತಿ','This independent college project records account details, password hashes, verification requests, route and stop selections, tickets, pass records, payment references and scan results. Use fictional information. Never submit Aadhaar numbers or real identity documents.','ಈ ಕಾಲೇಜು ಯೋಜನೆಯಲ್ಲಿ ಖಾತೆಯ ವಿವರಗಳು, ಪಾಸ್‌ವರ್ಡ್ ಹ್ಯಾಶ್, ಪರಿಶೀಲನಾ ವಿನಂತಿಗಳು, ಮಾರ್ಗ, ನಿಲ್ದಾಣ, ಟಿಕೆಟ್, ಪಾಸ್, ಪಾವತಿ ಉಲ್ಲೇಖ ಮತ್ತು ಸ್ಕ್ಯಾನ್ ಫಲಿತಾಂಶಗಳು ದಾಖಲಾಗುತ್ತವೆ. ಕಾಲ್ಪನಿಕ ವಿವರಗಳನ್ನು ಬಳಸಿ. ಆಧಾರ್ ಸಂಖ್ಯೆ ಅಥವಾ ನಿಜವಾದ ದಾಖಲೆಗಳನ್ನು ನೀಡಬೇಡಿ.'],
  ['How information is used','ಮಾಹಿತಿಯ ಬಳಕೆ','We use these records for sign-in, fare calculation, booking, fraud prevention and troubleshooting. Conductors check tickets and passes. Administrators review concession requests. Cloudflare handles hosting and access, Supabase stores data, Resend delivers email codes and Razorpay handles test checkout.','ಸೈನ್ ಇನ್, ಪ್ರಯಾಣ ದರ, ಬುಕಿಂಗ್, ದುರುಪಯೋಗ ತಡೆ ಮತ್ತು ದೋಷ ಪರಿಹಾರಕ್ಕೆ ದಾಖಲೆಗಳನ್ನು ಬಳಸುತ್ತೇವೆ. ನಿರ್ವಾಹಕರು ಟಿಕೆಟ್ ಮತ್ತು ಪಾಸ್ ಪರಿಶೀಲಿಸುತ್ತಾರೆ. ಆಡಳಿತಾಧಿಕಾರಿ ರಿಯಾಯಿತಿ ವಿನಂತಿಗಳನ್ನು ಪರಿಶೀಲಿಸುತ್ತಾರೆ. Cloudflare ಹೋಸ್ಟಿಂಗ್, Supabase ಸಂಗ್ರಹಣೆ, Resend ಇಮೇಲ್ ಕೋಡ್ ಮತ್ತು Razorpay ಪರೀಕ್ಷಾ ಪಾವತಿಗೆ ಬಳಕೆಯಾಗುತ್ತವೆ.'],
  ['Cookies and choices','ಕುಕೀಗಳು ಮತ್ತು ಆಯ್ಕೆಗಳು','Essential cookies keep access and sign-in working. Your browser saves language and analytics preferences locally. With permission, Cloudflare Web Analytics measures page visits, referrers and loading performance. Change your choice in Cookie settings below. Disabling analytics reloads the page.','ಅಗತ್ಯ ಕುಕೀಗಳು ಪ್ರವೇಶಕ್ಕೆ ಬೇಕು. ಭಾಷೆ ಮತ್ತು ವಿಶ್ಲೇಷಣೆಯ ಆಯ್ಕೆಗಳು ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಉಳಿಯುತ್ತವೆ. ಅನುಮತಿ ನೀಡಿದರೆ Cloudflare Web Analytics ಪುಟ ಭೇಟಿಗಳು, ಮೂಲ ತಾಣ ಮತ್ತು ವೇಗವನ್ನು ಅಳೆಯುತ್ತದೆ. ಕೆಳಗಿನ ಕುಕೀ ಆಯ್ಕೆಗಳಲ್ಲಿ ಬದಲಾಯಿಸಿ. ವಿಶ್ಲೇಷಣೆ ನಿಲ್ಲಿಸಿದಾಗ ಪುಟ ಮರುಲೋಡ್ ಆಗುತ್ತದೆ.'],
  ['Records and requests','ದಾಖಲೆಗಳು ಮತ್ತು ವಿನಂತಿಗಳು','Signing out ends your session. Account and transaction records can remain in the demo database until the team removes them. Ask the project administrator who shared this demo for access, corrections or deletion. Never send a password or login code.','ಸೈನ್ ಔಟ್ ಮಾಡಿದಾಗ ಸೆಷನ್ ಮುಗಿಯುತ್ತದೆ. ತಂಡ ಅಳಿಸುವವರೆಗೆ ಖಾತೆ ಮತ್ತು ವ್ಯವಹಾರದ ದಾಖಲೆಗಳು ಉಳಿಯಬಹುದು. ವಿವರ ಪಡೆಯಲು, ತಿದ್ದಲು ಅಥವಾ ಅಳಿಸಲು ಈ ಪ್ರಾತ್ಯಕ್ಷಿಕೆ ಹಂಚಿಕೊಂಡ ಆಡಳಿತಾಧಿಕಾರಿಯನ್ನು ಸಂಪರ್ಕಿಸಿ. ಪಾಸ್‌ವರ್ಡ್ ಅಥವಾ ಕೋಡ್ ಕಳುಹಿಸಬೇಡಿ.'],
];
const terms = [
  ['Terms and Conditions','ನಿಯಮಗಳು ಮತ್ತು ಷರತ್ತುಗಳು'],
  ['For demonstration only','ಪ್ರಾತ್ಯಕ್ಷಿಕೆಗೆ ಮಾತ್ರ','This is an independent student project. It is not an official BMTC service. Tickets, QR codes, passes and approvals shown here do not authorize real travel or establish eligibility for government benefits.','ಇದು ವಿದ್ಯಾರ್ಥಿಗಳ ಸ್ವತಂತ್ರ ಯೋಜನೆ. ಇದು ಅಧಿಕೃತ ಬಿಎಂಟಿಸಿ ಸೇವೆಯಲ್ಲ. ಇಲ್ಲಿನ ಟಿಕೆಟ್, ಕ್ಯೂಆರ್ ಕೋಡ್, ಪಾಸ್ ಮತ್ತು ಅನುಮೋದನೆಗಳು ನಿಜವಾದ ಪ್ರಯಾಣಕ್ಕೆ ಅಥವಾ ಸರ್ಕಾರಿ ಸೌಲಭ್ಯಕ್ಕೆ ಮಾನ್ಯವಲ್ಲ.'],
  ['Use test data','ಪರೀಕ್ಷಾ ಮಾಹಿತಿ ಬಳಸಿ','Use only authorized accounts, fictional passenger details and test payment methods. Do not pay real money, upload identity documents, share credentials, reuse tickets or interfere with other accounts.','ಅನುಮತಿಸಿದ ಖಾತೆ, ಕಾಲ್ಪನಿಕ ವಿವರ ಮತ್ತು ಪರೀಕ್ಷಾ ಪಾವತಿ ವಿಧಾನ ಮಾತ್ರ ಬಳಸಿ. ನಿಜವಾದ ಹಣ ಪಾವತಿಸಬೇಡಿ. ಗುರುತಿನ ದಾಖಲೆ ಅಪ್‌ಲೋಡ್ ಮಾಡಬೇಡಿ. ಪ್ರವೇಶ ವಿವರ ಹಂಚಬೇಡಿ. ಟಿಕೆಟ್ ಮರುಬಳಕೆ ಅಥವಾ ಇತರ ಖಾತೆಗಳಿಗೆ ಅಡ್ಡಿ ಮಾಡಬೇಡಿ.'],
  ['Bookings and availability','ಬುಕಿಂಗ್ ಮತ್ತು ಲಭ್ಯತೆ','Routes, fares and concession rules are sample data. A single-use ticket belongs to its assigned trip. Test records may be reset and access may be interrupted during development. Report errors to the project administrator.','ಮಾರ್ಗಗಳು, ದರಗಳು ಮತ್ತು ರಿಯಾಯಿತಿ ನಿಯಮಗಳು ಮಾದರಿಗಳು. ಟಿಕೆಟ್ ನಿಗದಿತ ಪ್ರಯಾಣಕ್ಕೆ ಒಮ್ಮೆ ಮಾತ್ರ ಮಾನ್ಯ. ಅಭಿವೃದ್ಧಿ ಸಮಯದಲ್ಲಿ ದಾಖಲೆಗಳನ್ನು ತೆರವುಗೊಳಿಸಬಹುದು ಮತ್ತು ಸೇವೆಯಲ್ಲಿ ವ್ಯತ್ಯಯ ಉಂಟಾಗಬಹುದು. ದೋಷಗಳನ್ನು ಆಡಳಿತಾಧಿಕಾರಿಗೆ ತಿಳಿಸಿ.'],
];
export default function PolicyPage({ isTerms }) {
  const i = useLanguage().language === 'kn' ? 1 : 0;
  const [heading,...sections] = isTerms ? terms : privacy;
  return <article className="policy">
    <Link to="/">← {i ? 'ಮುಖಪುಟ' : 'Home'}</Link>
    <h1>{heading[i]}</h1>
    {sections.map(row => <section key={row[0]}><h2>{row[i]}</h2><p>{row[i+2]}</p></section>)}
    <Link to={isTerms ? '/privacy' : '/terms'}>{(isTerms ? privacy : terms)[0][i]} →</Link>
  </article>;
}
