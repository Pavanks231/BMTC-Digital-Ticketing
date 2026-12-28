import { StudentApplicationReview } from './pages/StudentApplication.jsx';
import { lazy, Suspense, useEffect } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import AppHeader from './components/AppHeader.jsx';
import SiteFooter from './components/SiteFooter.jsx';
import {pageInfo} from './site.mjs';
import './release.css';
const PolicyPage = lazy(() => import('./pages/PolicyPage.jsx'));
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
  const { title, description, found } = pageInfo(location.pathname);
  useEffect(() => {
    document.title = title;
    document.querySelector('meta[name="description"]').content = description;
  }, [title, description]);

  return (
    <LanguageProvider>
      <div className="app-shell">
        <AppHeader />
        <main>
          <Suspense fallback={<PageLoading />}>
            {found ? <Routes>
              <Route path="/privacy" element={<PolicyPage />} />
              <Route path="/terms" element={<PolicyPage isTerms />} />
              <Route path="/" element={<AuthGatewayPage />} />
              <Route path="/passenger/*" element={<PassengerPage />} />
              <Route path="/conductor/*" element={<ConductorPage />} />
              <Route path="/routes" element={<TransitPage />} />
              <Route path="/admin" element={<AdminPage />} />
              <Route path="/admin/student-applications" element={<StudentApplicationReview />} />
              <Route path="/admin/bus-qrs" element={<AdminBusQrsPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes> : <NotFoundPage />}
          </Suspense>
        </main>
        <SiteFooter />
      </div>
    </LanguageProvider>
  );
}

