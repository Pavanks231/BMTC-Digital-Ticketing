import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import QRCode from 'qrcode';
import { useLanguage } from '../context/LanguageContext.jsx';
import api from '../services/api.js';
import './TransitPage.css';

function formatTime(value) {
  return value ? value.slice(0, 5) : '—';
}

function BusStaticQr({ bus, t }) {
  const qrContainer = useRef(null);
  const [visible, setVisible] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [qrError, setQrError] = useState(false);

  useEffect(() => {
    const element = qrContainer.current;
    if (!element || !('IntersectionObserver' in window)) {
      setVisible(true);
      return undefined;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: '100px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return undefined;
    let current = true;
    QRCode.toDataURL(bus.staticQrValue, {
      errorCorrectionLevel: 'Q',
      margin: 1,
      width: 160,
      color: { dark: '#173c30', light: '#ffffff' },
    })
      .then((dataUrl) => { if (current) setQrDataUrl(dataUrl); })
      .catch(() => { if (current) setQrError(true); });
    return () => { current = false; };
  }, [bus.staticQrValue, visible]);

  return (
    <div className="bus-static-qr" ref={qrContainer}>
      {qrDataUrl ? (
        <img src={qrDataUrl} alt={`${t('Static bus QR code for')} ${bus.registrationNumber}`} />
      ) : (
        <span className="bus-qr-placeholder" role={qrError ? 'alert' : 'status'}>
          {t(qrError ? 'Could not generate the bus QR code.' : 'Preparing bus QR…')}
        </span>
      )}
      <span>{t('STATIC BUS QR')}</span>
      {qrDataUrl && <a href={qrDataUrl} download={`${bus.registrationNumber}-bus-qr.png`}>{t('Download')}</a>}
    </div>
  );
}

export default function TransitPage({ passengerView = false }) {
  const { t } = useLanguage();
  const [search, setSearch] = useState('');
  const [routes, setRoutes] = useState([]);
  const [buses, setBuses] = useState([]);
  const [selection, setSelection] = useState({ routeCode: '', direction: '' });
  const [routeDetail, setRouteDetail] = useState(null);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busError, setBusError] = useState('');
  const [catalogError, setCatalogError] = useState('');
  const [detailError, setDetailError] = useState('');

  useEffect(() => {
    if (passengerView) return;
    let cancelled = false;
    api.get('/transit/buses')
      .then(({ data }) => {
        if (!cancelled) setBuses(data.buses);
      })
      .catch((error) => {
        if (!cancelled) setBusError(error.response?.data?.message || 'Could not load the bus register.');
      });
    return () => { cancelled = true; };
  }, [passengerView]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setCatalogLoading(true);
      setCatalogError('');
      try {
        const { data } = await api.get('/transit/routes', {
          params: search.trim() ? { q: search.trim() } : {},
          signal: controller.signal,
        });
        setRoutes(data.routes);
        setSelection((current) => {
          const selectedRoute = data.routes.find((route) => route.routeCode === current.routeCode) || data.routes[0];
          if (!selectedRoute) return { routeCode: '', direction: '' };
          const hasCurrentDirection = selectedRoute.directions.some((item) => item.name === current.direction);
          return {
            routeCode: selectedRoute.routeCode,
            direction: hasCurrentDirection ? current.direction : selectedRoute.directions[0]?.name || '',
          };
        });
      } catch (error) {
        if (!controller.signal.aborted) {
          setRoutes([]);
          setCatalogError(error.response?.data?.message || 'Could not load routes. Check the backend and MySQL connection.');
        }
      } finally {
        if (!controller.signal.aborted) setCatalogLoading(false);
      }
    }, 180);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [search]);

  useEffect(() => {
    if (!selection.routeCode || !selection.direction) {
      setRouteDetail(null);
      return undefined;
    }

    const controller = new AbortController();
    async function loadDirection() {
      setDetailLoading(true);
      setDetailError('');
      try {
        const routeCode = encodeURIComponent(selection.routeCode);
        const direction = encodeURIComponent(selection.direction);
        const { data } = await api.get(`/transit/routes/${routeCode}/directions/${direction}`, {
          signal: controller.signal,
        });
        setRouteDetail(data.route);
      } catch (error) {
        if (!controller.signal.aborted) {
          setRouteDetail(null);
          setDetailError(error.response?.data?.message || 'Could not load this route direction.');
        }
      } finally {
        if (!controller.signal.aborted) setDetailLoading(false);
      }
    }
    loadDirection();
    return () => controller.abort();
  }, [selection]);

  const selectedRoute = useMemo(
    () => routes.find((route) => route.routeCode === selection.routeCode) || null,
    [routes, selection.routeCode],
  );

  function chooseRoute(route) {
    setSelection({ routeCode: route.routeCode, direction: route.directions[0]?.name || '' });
  }

  return (
    <section className="transit-page page-width">
      <Link className="back-link" to={passengerView ? "/passenger" : "/"}>← {t('Back to home')}</Link>

      <header className="transit-heading">
        <div>
          <p className="eyebrow">{t('BUS · ROUTE · STOP REGISTER')}</p>
          <h1>{t('Know the route')}<br /><span>{t('before the ride.')}</span></h1>
          <p className="transit-intro">{t('Search the imported route list, check directions, and follow each stop in sequence.')}</p>
        </div>
        <div className="transit-data-badge">
          <strong>200</strong>
          <span>{t('sample routes')}<br />{t('from your workbook')}</span>
        </div>
      </header>

      {!passengerView && <section className="bus-register" aria-labelledby="bus-register-title">
        <div className="transit-section-heading">
          <div>
            <p className="eyebrow">{t('FLEET')}</p>
            <h2 id="bus-register-title">{t('Bus register')}</h2>
          </div>
          <span>{buses.length} {t('active')} {buses.length === 1 ? t('bus') : t('buses')}</span>
        </div>
        {busError ? <p className="transit-error" role="alert">{t(busError)}</p> : buses.length ? (
          <div className="bus-register-grid">
            {buses.map((bus) => (
              <article className="bus-register-card" key={bus.id}>
                <span className="bus-symbol" aria-hidden="true">B</span>
                <div className="bus-register-main">
                  <span className={`bus-state ${bus.status}`}><i />{t(bus.status === 'running' ? 'In service' : 'Available')}</span>
                  <h3>{bus.registrationNumber}</h3>
                  {bus.trip ? (
                    <p>{t('Trip')} {bus.trip.code} · {t('ROUTE')} {bus.trip.routeCode} {bus.trip.direction}<br /><span>{t('Current stop: {stop}', { stop: bus.trip.currentStop || t('Not set') })}</span></p>
                  ) : <p>{t('No running trip assigned')}</p>}
                </div>
                <BusStaticQr bus={bus} t={t} />
              </article>
            ))}
          </div>
        ) : (
          <p className="transit-empty-inline">{catalogLoading ? t('Loading bus register…') : t('No active buses are currently listed.')}</p>
        )}
      </section>}

      <section className="route-management" aria-labelledby="route-management-title">
        <div className="transit-section-heading route-management-heading">
          <div>
            <p className="eyebrow">{t('ROUTES & STOPS')}</p>
            <h2 id="route-management-title">{t('Route directory')}</h2>
          </div>
          <label className="route-search">
            <span className="sr-only">{t('Search by route, name, or stop')}</span>
            <span aria-hidden="true">⌕</span>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t('Search route, name, or stop')}
              maxLength={80}
            />
          </label>
        </div>

        {catalogError && <p className="transit-error" role="alert">{t(catalogError)}</p>}
        <div className="route-browser">
          <aside className="route-results" aria-label={t('Matching routes')} aria-busy={catalogLoading}>
            <div className="route-results-heading">
              <strong>{catalogLoading ? t('Searching…') : `${routes.length} ${routes.length === 1 ? t('route') : t('routes')}`}</strong>
              <span>{t('Choose a route')}</span>
            </div>
            {routes.map((route) => (
              <button
                className={`route-result ${selection.routeCode === route.routeCode ? 'selected' : ''}`}
                type="button"
                key={route.routeCode}
                aria-pressed={selection.routeCode === route.routeCode}
                onClick={() => chooseRoute(route)}
              >
                <span className="route-result-code">{route.routeCode}</span>
                <span className="route-result-copy">
                  <strong>{route.routeName}</strong>
                  <small>{route.directions.length} {t(route.directions.length === 1 ? 'direction' : 'directions')} · {route.directions.reduce((sum, item) => sum + item.stopCount, 0)} {t('listed stop entries')}</small>
                </span>
                <span className="route-result-arrow" aria-hidden="true">›</span>
              </button>
            ))}
            {!catalogLoading && !catalogError && routes.length === 0 && (
              <p className="route-no-results">{t('No routes or stops match “{search}”. Try another search.', { search })}</p>
            )}
          </aside>

          <article className="route-detail" aria-live="polite" aria-busy={detailLoading}>
            {detailError && <p className="transit-error" role="alert">{t(detailError)}</p>}
            {detailLoading ? <p className="transit-empty-inline">{t('Loading route details…')}</p> : routeDetail ? (
              <>
                <div className="route-detail-topline">
                  <span className="route-detail-kicker">{t('ROUTE')} {routeDetail.routeCode}</span>
                  <span className="route-source">{t(routeDetail.source === 'provided_workbook' ? 'Workbook data' : 'Local data')}</span>
                </div>
                <div className="route-detail-title">
                  <div>
                    <h2>{routeDetail.routeName}</h2>
                    <p>{routeDetail.description}</p>
                  </div>
                  <label className="direction-select-label">
                    <span>{t('Direction')}</span>
                    <select
                      value={selection.direction}
                      onChange={(event) => setSelection((current) => ({ ...current, direction: event.target.value }))}
                    >
                      {selectedRoute?.directions.map((direction) => (
                        <option key={direction.name} value={direction.name}>{direction.name}</option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="route-facts">
                  <div><span>{t('Listed stops')}</span><strong>{routeDetail.stops.length}</strong></div>
                  <div><span>{t('Trips in source')}</span><strong>{routeDetail.scheduledTrips}</strong></div>
                  <div><span>{t('First / last')}</span><strong>{formatTime(routeDetail.firstTrip)} / {formatTime(routeDetail.lastTrip)}</strong></div>
                </div>

                <div className="stop-sequence-heading">
                  <div><p className="eyebrow">{t('ORDERED STOPS')}</p><h3>{t('Journey sequence')}</h3></div>
                  <span>{t('Boarding order')}</span>
                </div>
                <ol className="catalog-stop-list">
                  {routeDetail.stops.map((stop) => (
                    <li key={stop.sequence}>
                      <span className="catalog-stop-number">{String(stop.sequence).padStart(2, '0')}</span>
                      <span className="catalog-stop-name">{stop.name}</span>
                      {stop.distanceFromPreviousKm !== null && (
                        <small>{stop.distanceFromPreviousKm} km</small>
                      )}
                    </li>
                  ))}
                </ol>
                <p className="distance-note">{t('Stop distances are shown only when the source data provides them. Route order is preserved from the supplied workbook.')}</p>
              </>
            ) : !catalogLoading && !routes.length ? (
              <div className="route-detail-placeholder"><span className="route-placeholder-icon">⌕</span><h2>{t('No route selected')}</h2><p>{t('Try a different route name, code, or stop.')}</p></div>
            ) : (
              <p className="transit-empty-inline">{t('Choose a route to see its directions and stops.')}</p>
            )}
          </article>
        </div>
      </section>
    </section>
  );
}
