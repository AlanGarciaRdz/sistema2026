const express = require('express');
const cors = require('cors');
require('dotenv').config({ path: process.env.NODE_ENV === 'production' ? '.env.production' : '.env' });

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Import routes
const clientsRoutes = require('./routes/clients');
const quotesRoutes = require('./routes/quotes');
const contractsRoutes = require('./routes/contracts');
const paymentsRoutes = require('./routes/payments');
const paymentAccountsRoutes = require('./routes/paymentAccounts');
const expensesRoutes = require('./routes/expenses');
const driversRoutes = require('./routes/drivers');
const vehiclesRoutes = require('./routes/vehicles');
const assignmentsRoutes = require('./routes/assignments');
const dashboardRoutes = require('./routes/dashboard');
const maintenanceRoutes = require('./routes/maintenance');
const driverPortalRoutes = require('./routes/driverPortal');
const vehicleReportPortalRoutes = require('./routes/vehicleReportPortal');
const reportsRoutes = require('./routes/reports');
const companyDocumentsRoutes = require('./routes/companyDocuments');
const botRoutes = require('./routes/bot');
const { ensureCashAccounts } = require('./utils/ensureCashAccounts');
const { ensureOpeningBalances } = require('./utils/ensureOpeningBalances');

// Use routes
app.use('/api/clients', clientsRoutes);
app.use('/api/quotes', quotesRoutes);
app.use('/api/contracts', contractsRoutes);
app.use('/api/payments', paymentsRoutes);
app.use('/api/payment-accounts', paymentAccountsRoutes);
app.use('/api/expenses', expensesRoutes);
app.use('/api/drivers', driversRoutes);
app.use('/api/vehicles', vehiclesRoutes);
app.use('/api/assignments', assignmentsRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/maintenance', maintenanceRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/company-documents', companyDocumentsRoutes);
app.use('/api/bot', botRoutes);
// Público para choferes (sin sesión); la app del panel usa login en el frontend.
app.use('/api/driver-portal', driverPortalRoutes);
app.use('/api/vehicle-report-portal', vehicleReportPortalRoutes);

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({ success: true, message: 'Server is running' });
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ success: false, error: 'Something went wrong!' });
});

// Start server
ensureCashAccounts()
  .then(() => ensureOpeningBalances())
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Server is running on port ${PORT}`);
      console.log(`API available at http://localhost:${PORT}/api`);
    });
  })
  .catch((err) => {
    console.error('No se pudo consolidar cuentas de caja:', err);
    process.exit(1);
  });

module.exports = app;
