import React, { useState } from 'react';
import { BrowserRouter as Router, Routes, Route, Outlet } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import ProtectedRoute from './components/ProtectedRoute';
import Sidebar from './components/Sidebar';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Clients from './pages/Clients';
import Quotes from './pages/Quotes';
import Contracts from './pages/Contracts';
import Payments from './pages/Payments';
import Expenses from './pages/Expenses';
import Drivers from './pages/Drivers';
import Vehicles from './pages/Vehicles';
import Assignments from './pages/Assignments';
import PaymentAccounts from './pages/PaymentAccounts';
import Trips from './pages/Trips';
import Maintenance from './pages/Maintenance';
import Reports from './pages/Reports';
import Documentation from './pages/Documentation';
import DriverContractPortal from './pages/DriverContractPortal';
import VehicleReportPortal from './pages/VehicleReportPortal';
import VehicleUnitPortal from './pages/VehicleUnitPortal';
import VehicleInspectionWizard from './pages/VehicleInspectionWizard';

function MainLayout() {
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  return (
    <div className="flex min-h-screen bg-gray-100">
      <Sidebar
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={() => setIsSidebarCollapsed((c) => !c)}
      />
      <main
        className={`min-w-0 flex-1 overflow-x-hidden transition-all duration-300 pt-4 ${
          isSidebarCollapsed ? 'lg:ml-0' : 'lg:ml-64'
        }`}
      >
        <div className="mx-auto w-full max-w-7xl px-3 sm:px-4">
          <Outlet />
        </div>
      </main>
    </div>
  );
}

function App() {
  return (
    <AuthProvider>
      <Router basename="/sistema">
        <Routes>
          <Route path="/login" element={<Login />} />
          {/* Portal chofer: sin login (acceso por número de contrato en la URL). No mover dentro de ProtectedRoute. */}
          <Route path="/c/:contractNumber" element={<DriverContractPortal />} />
          <Route path="/u/:vehicleKey" element={<VehicleUnitPortal />} />
          <Route path="/u/:vehicleKey/incidente" element={<VehicleReportPortal />} />
          <Route path="/u/:vehicleKey/inspeccion" element={<VehicleInspectionWizard />} />
          <Route path="/u/:vehicleKey/inspeccion/:inspectionId" element={<VehicleInspectionWizard />} />
          <Route element={<ProtectedRoute />}>
            <Route element={<MainLayout />}>
              <Route index element={<Dashboard />} />
              <Route path="clients" element={<Clients />} />
              <Route path="quotes" element={<Quotes />} />
              <Route path="contracts" element={<Contracts />} />
              <Route path="payments" element={<Payments />} />
              <Route path="expenses" element={<Expenses />} />
              <Route path="drivers" element={<Drivers />} />
              <Route path="vehicles" element={<Vehicles />} />
              <Route path="assignments" element={<Assignments />} />
              <Route path="trips" element={<Trips />} />
              <Route path="payment-accounts" element={<PaymentAccounts />} />
              <Route path="maintenance" element={<Maintenance />} />
              <Route path="reports" element={<Reports />} />
              <Route path="documentation" element={<Documentation />} />
            </Route>
          </Route>
        </Routes>
      </Router>
    </AuthProvider>
  );
}

export default App;
