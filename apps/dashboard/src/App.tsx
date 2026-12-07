import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';

import { Layout } from './components/Layout';
import { Approvals } from './pages/Approvals';
import { Audit } from './pages/Audit';
import { IncidentDetailPage } from './pages/IncidentDetail';
import { Incidents } from './pages/Incidents';
import { Integrations } from './pages/Integrations';
import { NeedsYou } from './pages/NeedsYou';
import { NotFound } from './pages/NotFound';
import { OverviewPage } from './pages/Overview';
import { Policies } from './pages/Policies';
import { SettingsPage } from './pages/Settings';

const client = new QueryClient({
  defaultOptions: {
    queries: { refetchOnWindowFocus: true, retry: 1, staleTime: 2000 },
  },
});

export function App() {
  return (
    <QueryClientProvider client={client}>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<OverviewPage />} />
            <Route path="incidents" element={<Incidents />} />
            <Route path="incidents/:id" element={<IncidentDetailPage />} />
            <Route path="needs-you" element={<NeedsYou />} />
            <Route path="fixes" element={<Approvals />} />
            <Route path="approvals" element={<Navigate to="/needs-you" replace />} />
            <Route path="policies" element={<Policies />} />
            <Route path="integrations" element={<Integrations />} />
            <Route path="audit" element={<Audit />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
