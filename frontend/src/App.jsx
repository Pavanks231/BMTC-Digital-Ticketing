import { lazy, Suspense } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import AppHeader from './components/AppHeader.jsx';
import AppFooter from './components/AppFooter.jsx';
import { LanguageProvider, useLanguage } from './context/LanguageContext.jsx';

const AuthGatewayPage = lazy(() => import('./pages/AuthGatewayPage.jsx'));
const PassengerPage = lazy(() => import('./pages/PassengerPage.jsx'));
const ConductorPage = lazy(() => import('./pages/ConductorPage.jsx'));
const TransitPage = lazy(() => import('./pages/TransitPage.jsx'));
const AdminPage = lazy(() => import('./pages/AdminPage.jsx'));
const AdminBusQrsPage = lazy(() => import('./pages/AdminBusQrsPage.jsx'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage.jsx'));

function PageLoading() {
  const { t } = useLanguage();
  return <p className="app-page-loading" role="status">{t('Loading page…')}</p>;
}

export default function App() {
  const location = useLocation();
  const isGateway = location.pathname === '/';

  return (
    <LanguageProvider>
      <div className="app-shell">
        <AppHeader />
        <main>
          <Suspense fallback={<PageLoading />}>
            <Routes>
              <Route path="/" element={<AuthGatewayPage />} />
              <Route path="/passenger/*" element={<PassengerPage />} />
              <Route path="/conductor/*" element={<ConductorPage />} />
              <Route path="/routes" element={<TransitPage />} />
              <Route path="/admin" element={<AdminPage />} />
              <Route path="/admin/bus-qrs" element={<AdminBusQrsPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
        </main>
        {!isGateway && <AppFooter />}
      </div>
    </LanguageProvider>
  );
}
