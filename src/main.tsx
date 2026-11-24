import { I18nProvider, Toast } from '@heroui/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from 'next-themes';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router';
import { AppHeader } from '@/components/AppHeader';
import { TripPage } from '@/pages/TripPage';
import { LibraryPage } from '@/pages/LibraryPage';
import { ActivitiesPage } from '@/pages/ActivitiesPage';
import { DiscoverPage } from '@/pages/DiscoverPage';
import { TripsPage } from '@/pages/TripsPage';
import './index.css';

const queryClient = new QueryClient();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider locale="fr-FR">
      <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
        <QueryClientProvider client={queryClient}>
          <BrowserRouter>
            <AppHeader />
            <Routes>
              <Route path="/" element={<TripsPage />} />
              <Route path="/decouvrir" element={<DiscoverPage />} />
              <Route path="/voyages/:slug" element={<TripPage />} />
              <Route path="/randos" element={<LibraryPage />} />
              <Route path="/journal" element={<ActivitiesPage />} />
              <Route path="/sorties" element={<ActivitiesPage />} />
            </Routes>
          </BrowserRouter>
          <Toast.Provider placement="bottom end" />
        </QueryClientProvider>
      </ThemeProvider>
    </I18nProvider>
  </StrictMode>,
);
