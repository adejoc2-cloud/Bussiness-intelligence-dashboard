import { BrowserRouter, Route, Routes } from 'react-router-dom';

import Landing from './pages/Landing';
import OwnerDashboard from './pages/owner/Dashboard';
import OwnerLogin from './pages/owner/OwnerLogin';
import Products from './pages/owner/Products';
import StockIn from './pages/owner/StockIn';
import StockCount from './pages/owner/StockCount';
import Staff from './pages/owner/Staff';
import Expenses from './pages/owner/Expenses';
import Analytics from './pages/owner/Analytics';
import Settings from './pages/owner/Settings';
import AIAdvisor from './pages/owner/AIAdvisor';
import Billing from './pages/owner/Billing';
import { StaffRouteGuard } from './components/StaffRouteGuard';
import StaffLogin from './pages/staff/StaffLogin';
import StaffSales from './pages/staff/StaffSales';
import AdminLogin from './pages/admin/AdminLogin';
import AdminDashboard from './pages/admin/AdminDashboard';
import { ErrorBoundary } from './components/ErrorBoundary';

export default function App() {
  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-gray-950 text-white">
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/owner/login" element={<OwnerLogin />} />
            <Route path="/owner/dashboard" element={<OwnerDashboard />} />
            <Route path="/owner/products" element={<Products />} />
            <Route path="/owner/stock-in" element={<StockIn />} />
            <Route path="/owner/stock-count" element={<StockCount />} />
            <Route path="/owner/staff" element={<Staff />} />
            <Route path="/owner/expenses" element={<Expenses />} />
            <Route path="/owner/analytics" element={<Analytics />} />
            <Route path="/owner/ai-advisor" element={<AIAdvisor />} />
            <Route path="/owner/settings" element={<Settings />} />
            <Route path="/owner/billing" element={<Billing />} />
            <Route path="/staff" element={<StaffLogin />} />
            <Route path="/admin" element={<AdminLogin />} />
            <Route path="/admin/dashboard" element={<AdminDashboard />} />
            <Route
              path="/staff/sales"
              element={
                <StaffRouteGuard>
                  <StaffSales />
                </StaffRouteGuard>
              }
            />
          </Routes>
        </BrowserRouter>
      </div>
    </ErrorBoundary>
  );
}
