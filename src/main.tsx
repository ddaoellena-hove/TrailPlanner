import { I18nProvider, Toast } from '@heroui/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from 'next-themes';
import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router';
import { AppHeader } from '@/components/AppHeader';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { TripPage } from '@/pages/TripPage';
import { LibraryPage } from '@/pages/LibraryPage';
import { ActivitiesPage } from '@/pages/ActivitiesPage';
import { DiscoverPage } from '@/pages/DiscoverPage';
import { TripsPage } from '@/pages/TripsPage';
import { GoPage } from '@/pages/GoPage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import './index.css';

const STATIC_ROUTE_TITLES: Record<string, string> = {
  '/': 'Mes voyages · Itinera',
  '/decouvrir': 'Découvrir · Itinera',
  '/randos': 'Mes randos · Itinera',
  '/journal': 'Journal · Itinera',
  '/sorties': 'Journal · Itinera',
};

function resolveRouteTitle(pathname: string): string | null {
  // /voyages/:slug gère son propre titre avec le nom du voyage.
  if (/^\/voyages\/[^/]+$/.test(pathname)) return null;
  if (pathname in STATIC_ROUTE_TITLES) return STATIC_ROUTE_TITLES[pathname] ?? null;
  if (pathname === '/go' || pathname.startsWith('/go/')) return 'Go · Itinera';
  return 'Page introuvable · Itinera';
}

function RouteTitle() {
  const { pathname } = useLocation();

  useEffect(() => {
    const title = resolveRouteTitle(pathname);
    if (title !== null) {
      document.title = title;
    }
  }, [pathname]);

  return null;
}

const queryClient = new QueryClient();

// V6 — service worker PWA (hors-ligne), enregistré uniquement en build de production.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((error) => {
      console.warn('Service worker non enregistré :', error);
    });
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider locale="fr-FR">
      <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
        <QueryClientProvider client={queryClient}>
          <BrowserRouter>
            <RouteTitle />
            <AppHeader />
            <ErrorBoundary>
              <Routes>
                <Route path="/" element={<TripsPage />} />
                <Route path="/decouvrir" element={<DiscoverPage />} />
                <Route path="/voyages/:slug" element={<TripPage />} />
                <Route path="/randos" element={<LibraryPage />} />
                <Route path="/journal" element={<ActivitiesPage />} />
                <Route path="/sorties" element={<ActivitiesPage />} />
                <Route path="/go" element={<GoPage />} />
                <Route path="/go/:escapadeId" element={<GoPage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </ErrorBoundary>
          </BrowserRouter>
          <Toast.Provider placement="bottom end" />
        </QueryClientProvider>
      </ThemeProvider>
    </I18nProvider>
  </StrictMode>,
);
