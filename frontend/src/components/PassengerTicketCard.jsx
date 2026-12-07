import TicketQrCode from './TicketQrCode.jsx';
import { useLanguage } from '../context/LanguageContext.jsx';
import './PassengerTicketCard.css';

const CATEGORY_LABELS = {
  general: 'Adult / general',
  child: 'Child',
  senior_citizen: 'Senior citizen',
  student: 'Student',
};

function formatCurrency(amount, currency, locale) {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(amount);
}

function formatIssuedAt(value, locale) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Recently issued';
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export default function PassengerTicketCard({ ticket }) {
  const { language, t } = useLanguage();

  return (
    <article className="passenger-ticket-card" aria-labelledby="ticket-card-title">
      <div className="ticket-card-header">
        <div>
          <p className="eyebrow">{t('DIGITAL TICKET')}</p>
          <h3 id="ticket-card-title">{t('Ticket {reference}', { reference: ticket.reference })}</h3>
          <small>{t('Issued {date}', { date: formatIssuedAt(ticket.issuedAt, language === 'kn' ? 'kn-IN' : 'en-IN') })}</small>
        </div>
        <div className="ticket-card-actions">
          <span className={`ticket-status ticket-status-${ticket.status}`}>{t(ticket.status)}</span>
          <button className="ticket-print-button" type="button" onClick={() => window.print()}>{t('Print / save receipt')}</button>
        </div>
      </div>
      <div className="ticket-card-main">
        {ticket.status === 'valid'
          ? <TicketQrCode value={ticket.qrValue} reference={ticket.reference} />
          : <p className="receipt-inactive-code">{t('QR hidden because this ticket is {status}.', { status: t(ticket.status) })}</p>}
        <div className="ticket-card-details">
          <p className="ticket-route-label">{t('ROUTE')} {ticket.trip.routeCode} · {ticket.trip.direction}</p>
          <strong>{ticket.trip.routeName}</strong>
          <p className="ticket-journey"><span>{ticket.boardingStop.name}</span><i aria-hidden="true">→</i><span>{ticket.destinationStop.name}</span></p>
          <ul className="ticket-fare-items">
            {ticket.fare.lineItems.map((item) => (
              <li key={item.category}>
                <span>{t(CATEGORY_LABELS[item.category] || item.category)} × {item.count}</span>
                <b>{formatCurrency(item.subtotal, ticket.fare.currency, language === 'kn' ? 'kn-IN' : 'en-IN')}</b>
              </li>
            ))}
          </ul>
          <div className="ticket-total">
            <span>{t('Total fare')}</span>
            <strong>{formatCurrency(ticket.fare.total, ticket.fare.currency, language === 'kn' ? 'kn-IN' : 'en-IN')}</strong>
          </div>
          <p className="ticket-payment-note">
            {ticket.paymentStatus === 'not_required'
              ? t('No ride fare is due for the pass-covered ticket.')
              : ticket.paymentStatus === 'paid'
                ? t('Payment complete.')
                : t('Prototype ticket: payment processing is not integrated.')}
          </p>
        </div>
      </div>
      <p className="ticket-privacy-note">{t('The QR contains only a random ticket identifier. Ticket details stay in your account and are checked by the server.')}</p>
    </article>
  );
}
