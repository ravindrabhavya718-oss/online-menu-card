import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from './components/auth/ProtectedRoute';
import { InstallPromptBanner } from './components/pwa/InstallPromptBanner';
import { AuthProvider } from './context/AuthContext';
import { CartProvider } from './context/CartContext';
import { LanguageProvider } from './context/LanguageContext';
import { LandingPage } from './pages/LandingPage';
import { QrMenuPage } from './pages/QrMenuPage';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { KitchenDisplayPage } from './pages/staff/KitchenDisplayPage';
import { PosBillingPage } from './pages/staff/PosBillingPage';
import { StaffLoginPage } from './pages/staff/StaffLoginPage';
import { OwnerSetupPage } from './pages/staff/OwnerSetupPage';
import { AcceptStaffInvitationPage } from './pages/staff/AcceptStaffInvitationPage';
import { WaiterConsolePage } from './pages/staff/WaiterConsolePage';
import { CustomerLoyaltyPage } from './pages/customer/CustomerLoyaltyPage';

export function App() {
  return (
    <AuthProvider>
      <LanguageProvider>
        <CartProvider>
          <BrowserRouter basename={import.meta.env.BASE_URL}>
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/m/:token" element={<QrMenuPage />} />
              <Route path="/loyalty" element={<CustomerLoyaltyPage />} />
              <Route path="/staff/login" element={<StaffLoginPage />} />
              <Route path="/staff/setup" element={<OwnerSetupPage />} />
              <Route path="/staff/accept-invite" element={<AcceptStaffInvitationPage />} />

              <Route
                path="/kitchen"
                element={
                  <ProtectedRoute allowedRoles={['owner', 'manager', 'kitchen']}>
                    <KitchenDisplayPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/waiter"
                element={
                  <ProtectedRoute allowedRoles={['owner', 'manager', 'waiter']}>
                    <WaiterConsolePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/pos"
                element={
                  <ProtectedRoute allowedRoles={['owner', 'manager', 'cashier']}>
                    <PosBillingPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin"
                element={
                  <ProtectedRoute allowedRoles={['owner', 'manager']}>
                    <AdminDashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            <InstallPromptBanner />
          </BrowserRouter>
        </CartProvider>
      </LanguageProvider>
    </AuthProvider>
  );
}

export default App;
