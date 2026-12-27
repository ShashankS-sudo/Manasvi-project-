import { useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { Layout } from './components/Layout.tsx';
import { LoginPage } from './components/LoginPage.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { PatientsPage } from './pages/PatientsPage.tsx';
import { BedsPage } from './pages/BedsPage.tsx';
import { StaffPage } from './pages/StaffPage.tsx';
import { EquipmentPage } from './pages/EquipmentPage.tsx';
import { InventoryPage } from './pages/InventoryPage.tsx';
import { PredictionsPage } from './pages/PredictionsPage.tsx';
import { AllocationPage } from './pages/AllocationPage.tsx';
import { ReportsPage } from './pages/ReportsPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import type { NavSection } from './lib/types.ts';

function HospitalApp() {
  const { user, loading } = useAuth();
  const [activeNav, setActiveNav] = useState<NavSection>('dashboard');
  const [notificationVersion, setNotificationVersion] = useState(0);

  const bumpNotifications = () => setNotificationVersion((v) => v + 1);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F8FA]">
        <div className="text-sm text-slate-500">Loading Meridian Care...</div>
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  return (
    <Layout
      activeNav={activeNav}
      onNavigate={setActiveNav}
      notificationVersion={notificationVersion}
    >
      {activeNav === 'dashboard' && (
        <DashboardPage onNavigate={setActiveNav} onNotificationsChanged={bumpNotifications} />
      )}
      {activeNav === 'patients' && <PatientsPage onNotificationsChanged={bumpNotifications} />}
      {activeNav === 'beds' && <BedsPage onNotificationsChanged={bumpNotifications} />}
      {activeNav === 'staff' && <StaffPage onNotificationsChanged={bumpNotifications} />}
      {activeNav === 'equipment' && <EquipmentPage onNotificationsChanged={bumpNotifications} />}
      {activeNav === 'inventory' && <InventoryPage onNotificationsChanged={bumpNotifications} />}
      {activeNav === 'predictions' && <PredictionsPage onNotificationsChanged={bumpNotifications} />}
      {activeNav === 'allocations' && <AllocationPage onNotificationsChanged={bumpNotifications} />}
      {activeNav === 'reports' && <ReportsPage />}
      {activeNav === 'settings' && <SettingsPage onNotificationsChanged={bumpNotifications} />}
    </Layout>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <HospitalApp />
    </AuthProvider>
  );
}
