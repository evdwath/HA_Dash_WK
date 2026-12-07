import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import AdminPage from './pages/AdminPage';
import AlarmsPage from './pages/AlarmsPage';
import FleetOverviewPage from './pages/FleetOverviewPage';
import LoginPage from './pages/LoginPage';
import ReportsPage from './pages/ReportsPage';
import SiteDetailPage from './pages/SiteDetailPage';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/" element={<FleetOverviewPage />} />
        <Route path="/sites/:id" element={<SiteDetailPage />} />
        <Route path="/alarms" element={<AlarmsPage />} />
        <Route path="/reports" element={<ReportsPage />} />
        <Route path="/admin" element={<AdminPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
