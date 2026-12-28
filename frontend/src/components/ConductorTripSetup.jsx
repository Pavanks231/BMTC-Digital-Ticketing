import { useEffect, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.jsx';
import api from '../services/api.js';
import TicketQrCode from './TicketQrCode.jsx';
import { createStaticBusQrValue } from '../services/busQr.js';

export default function ConductorTripSetup({ trip, onChange }) {
  const { t } = useLanguage();
  const [choices, setChoices] = useState({ buses: [], routeDirections: [] });
  const [selection, setSelection] = useState({ busId: '', routeDirectionId: '' });
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (trip) return;
    let active = true;
    setLoading(true);
    api.get('/conductor/trip-options').then(({ data }) => {
      if (active) setChoices(data);
    }).catch(() => { if (active) setError('Could not load bus and route choices.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [trip?.id, version]);

  async function updateTrip(reverse) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const { data } = trip
        ? await api.post(`/conductor/trips/${trip.id}/end`, { reverse })
        : await api.post('/conductor/trips', { busId: Number(selection.busId), routeDirectionId: Number(selection.routeDirectionId) });
      setSelection({ busId: '', routeDirectionId: '' });
      onChange(data.dashboard);
    } catch (requestError) {
      if (!trip && requestError.response?.status === 409) {
        setSelection(current => ({ ...current, busId: '' }));
        setChoices(current => ({ ...current, buses: [] }));
        setVersion(current => current + 1);
      }
      setError(requestError.response?.data?.message || 'Could not update the trip. Please try again.');
    } finally { setBusy(false); }
  }
  const atLastStop = trip && trip.stops.length > 0 && trip.currentStopSequence === trip.stops.at(-1).sequence;
  return <section className="conductor-trip-setup">
    <h2>{t(trip ? 'Trip controls and bus QR' : 'Choose your bus and route')}</h2>
    {error && <p className="auth-message error" role="alert">{t(error)}</p>}
    {trip ? <>
      <div className="trip-control-actions">
        <button className="button button-primary" disabled={busy || !atLastStop || trip.canReverse === false} onClick={() => updateTrip(true)}>{t(trip.direction === 'Outbound' ? 'Switch to inbound' : 'Switch to outbound')}</button>
        <button className="button button-secondary" disabled={busy || !atLastStop} onClick={() => updateTrip(false)}>{t('End trip and release bus')}</button>
      </div>
      {atLastStop && trip.canReverse === false && <p className="dashboard-note">{t('A return route starting at this stop is unavailable.')}</p>}
      {!atLastStop && <p className="dashboard-note">{t('Update the current stop to the last stop to finish or reverse your trip.')}</p>}
      {busy && <p role="status">{t('Saving…')}</p>}
      <details><summary>{t('Permanent bus QR')}</summary>
        <TicketQrCode value={createStaticBusQrValue(trip.busRegistrationNumber)} reference={trip.busRegistrationNumber} purpose="bus" caption="Passengers scan this QR to book on this bus." />
      </details>
    </> : <form className="trip-selection-form" onSubmit={event => { event.preventDefault(); updateTrip(false); }}>
      <label>{t('Bus number')}<select required disabled={busy || loading} value={selection.busId} onChange={event => setSelection({ ...selection, busId: event.target.value })}>
        <option value="">{t('Choose an available bus')}</option>
        {choices.buses.map(bus => <option key={bus.id} value={bus.id}>{bus.registrationNumber}</option>)}
      </select></label>
      <label>{t('Route and direction')}<select required disabled={busy || loading} value={selection.routeDirectionId} onChange={event => setSelection({ ...selection, routeDirectionId: event.target.value })}>
        <option value="">{t('Choose a route direction')}</option>
        {choices.routeDirections.map(route => <option key={route.id} value={route.id}>{route.routeCode} · {route.routeName} · {t(route.direction)}</option>)}
      </select></label>
      {!loading && !choices.buses.length && <p>{t('All buses are currently assigned. Refresh when a bus becomes available.')}</p>}
      <div className="trip-control-actions">
        <button className="button button-primary" disabled={busy || loading || !selection.busId || !selection.routeDirectionId}>{t(busy ? 'Saving…' : 'Start trip')}</button>
        <button className="button button-secondary" type="button" disabled={busy || loading} onClick={() => { setSelection({ busId: '', routeDirectionId: '' }); setError(''); setVersion(current => current + 1); }}>{t('Refresh choices')}</button>
      </div>
    </form>}
  </section>;
}

