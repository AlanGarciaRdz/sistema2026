import axios from 'axios';

const API_BASE_URL = process.env.REACT_APP_API_URL || 'http://localhost:5000/api';

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Dashboard
export const getDashboardData = (params) => api.get('/dashboard', { params });

// Reports
export const getUnitReport = (params) => api.get('/reports/unit', { params });
export const getCompanyReport = (params) => api.get('/reports/company', { params });
export const getDriverReport = (params) => api.get('/reports/driver', { params });

// Clients
export const getClients = () => api.get('/clients');
export const getClientById = (id) => api.get(`/clients/${id}`);
export const createClient = (data) => api.post('/clients', data);
export const updateClient = (id, data) => api.put(`/clients/${id}`, data);
export const deleteClient = (id) => api.delete(`/clients/${id}`);

// Quotes
export const getQuotes = () => api.get('/quotes');
export const getQuoteById = (id) => api.get(`/quotes/${id}`);
export const createQuote = (data) => api.post('/quotes', data);
export const updateQuote = (id, data) => api.put(`/quotes/${id}`, data);
export const deleteQuote = (id) => api.delete(`/quotes/${id}`);

// Contracts
export const getContracts = () => api.get('/contracts');
export const getContractById = (id) => api.get(`/contracts/${id}`);
export const createContract = (data) => api.post('/contracts', data);
export const updateContract = (id, data) => api.put(`/contracts/${id}`, data);
export const bulkUpdateContractStatus = (ids, status) =>
  api.patch('/contracts/bulk-status', { ids, status });
/** Asigna folio OC y/o factura a varios contratos. Pasa solo las keys a actualizar. */
export const bulkUpdateContractRefs = (ids, refs = {}) =>
  api.patch('/contracts/bulk-refs', { ids, ...refs });
export const syncContractCalendar = (id) => api.post(`/contracts/${id}/calendar-sync`);
export const deleteContract = (id) => api.delete(`/contracts/${id}`);

// Payments
export const getPayments = () => api.get('/payments');
export const getPaymentById = (id) => api.get(`/payments/${id}`);
export const getPaymentsByContractNumber = (contractNumber) => api.get(`/payments/contract/${contractNumber}`);
export const createPayment = (data) => api.post('/payments', data);
export const createAccountTransfer = (data) => api.post('/payments/transfer', data);
export const updatePayment = (id, data) => api.put(`/payments/${id}`, data);
export const deletePayment = (id) => api.delete(`/payments/${id}`);

// Payment Accounts
export const getPaymentAccounts = (params) => api.get('/payment-accounts', { params });
export const getBusinessUnits = () => api.get('/payment-accounts/units/list');
export const getPaymentAccountById = (id) => api.get(`/payment-accounts/${id}`);
export const createPaymentAccount = (data) => api.post('/payment-accounts', data);
export const updatePaymentAccount = (id, data) => api.put(`/payment-accounts/${id}`, data);
export const deletePaymentAccount = (id) => api.delete(`/payment-accounts/${id}`);

// Expenses
export const getExpenses = (params) => api.get('/expenses', { params });
export const validateExpense = (id, data) => api.patch(`/expenses/${id}/validate`, data);
export const getExpenseById = (id) => api.get(`/expenses/${id}`);
export const createExpense = (data) => api.post('/expenses', data);
export const updateExpense = (id, data) => api.put(`/expenses/${id}`, data);
export const deleteExpense = (id) => api.delete(`/expenses/${id}`);

// Drivers
export const getDrivers = () => api.get('/drivers');
export const getDriverById = (id) => api.get(`/drivers/${id}`);
export const createDriver = (data) => api.post('/drivers', data);
export const updateDriver = (id, data) => api.put(`/drivers/${id}`, data);
export const deleteDriver = (id) => api.delete(`/drivers/${id}`);

// Vehicles
export const getVehicles = () => api.get('/vehicles');
export const getVehicleById = (id) => api.get(`/vehicles/${id}`);
export const createVehicle = (data) => api.post('/vehicles', data);
export const updateVehicle = (id, data) => api.put(`/vehicles/${id}`, data);
export const deleteVehicle = (id) => api.delete(`/vehicles/${id}`);

// Driver portal (choferes, sin login)
export const getDriverPortal = (contractNumber) =>
  api.get(`/driver-portal/${encodeURIComponent(contractNumber)}`);
export const postDriverPortalExpense = (contractNumber, data) =>
  api.post(`/driver-portal/${encodeURIComponent(contractNumber)}/expenses`, data);
export const postDriverPortalExpensesBulk = (contractNumber, data) =>
  api.post(`/driver-portal/${encodeURIComponent(contractNumber)}/expenses/bulk`, data);
export const postDriverPortalPayment = (contractNumber, data) =>
  api.post(`/driver-portal/${encodeURIComponent(contractNumber)}/payments`, data);
export const putDriverPortalExpense = (contractNumber, expenseId, data) =>
  api.put(
    `/driver-portal/${encodeURIComponent(contractNumber)}/expenses/${expenseId}`,
    data
  );
export const deleteDriverPortalExpense = (contractNumber, expenseId) =>
  api.delete(
    `/driver-portal/${encodeURIComponent(contractNumber)}/expenses/${expenseId}`
  );

// Portal público reportes de unidad (chofer, sin login)
export const getVehicleReportPortal = (vehicleKey) =>
  api.get(`/vehicle-report-portal/${encodeURIComponent(vehicleKey)}`);
export const postVehicleReportPortal = (vehicleKey, data) =>
  api.post(`/vehicle-report-portal/${encodeURIComponent(vehicleKey)}/reports`, data);

export const getVehicleInspectionPortalContext = (vehicleKey) =>
  api.get(`/vehicle-report-portal/${encodeURIComponent(vehicleKey)}/inspections/context`);
export const createVehicleInspectionPortal = (vehicleKey, data) =>
  api.post(`/vehicle-report-portal/${encodeURIComponent(vehicleKey)}/inspections`, data);
export const updateVehicleInspectionPortal = (vehicleKey, inspectionId, data) =>
  api.patch(
    `/vehicle-report-portal/${encodeURIComponent(vehicleKey)}/inspections/${inspectionId}`,
    data
  );
export const completeVehicleInspectionPortal = (vehicleKey, inspectionId, data) =>
  api.post(
    `/vehicle-report-portal/${encodeURIComponent(vehicleKey)}/inspections/${inspectionId}/complete`,
    data
  );

// Maintenance
export const getMaintenance = () => api.get('/maintenance');
export const getMaintenanceById = (id) => api.get(`/maintenance/${id}`);
export const createMaintenance = (data) => api.post('/maintenance', data);
export const updateMaintenance = (id, data) => api.put(`/maintenance/${id}`, data);
export const deleteMaintenance = (id) => api.delete(`/maintenance/${id}`);
export const syncMaintenanceExpenses = () => api.post('/maintenance/sync-expenses');
export const getMaintenanceFleet = () => api.get('/maintenance/fleet');
export const updateVehicleMileage = (vehicleId, data) =>
  api.patch(`/maintenance/vehicles/${vehicleId}/mileage`, data);
export const createServiceItem = (data) => api.post('/maintenance/service-items', data);
export const updateServiceItem = (id, data) => api.put(`/maintenance/service-items/${id}`, data);
export const deleteServiceItem = (id) => api.delete(`/maintenance/service-items/${id}`);
export const getIncidentReports = () => api.get('/maintenance/incident-reports');
export const createIncidentReport = (data) => api.post('/maintenance/incident-reports', data);
export const updateIncidentReport = (id, data) => api.put(`/maintenance/incident-reports/${id}`, data);
export const deleteIncidentReport = (id) => api.delete(`/maintenance/incident-reports/${id}`);
export const getVehicleInspections = (params) =>
  api.get('/maintenance/inspections', { params });
export const getVehicleInspectionById = (id) => api.get(`/maintenance/inspections/${id}`);

// Documentación administrativa RK
export const getCompanyDocuments = (params) => api.get('/company-documents', { params });
export const getCompanyDocumentById = (id) => api.get(`/company-documents/${id}`);
export const createCompanyDocument = (data) => api.post('/company-documents', data);
export const updateCompanyDocument = (id, data) => api.put(`/company-documents/${id}`, data);
export const deleteCompanyDocument = (id) => api.delete(`/company-documents/${id}`);

// Assignments
export const getAssignments = () => api.get('/assignments');
export const getAssignmentById = (id) => api.get(`/assignments/${id}`);
export const createAssignment = (data) => api.post('/assignments', data);
export const updateAssignment = (id, data) => api.put(`/assignments/${id}`, data);
export const deleteAssignment = (id) => api.delete(`/assignments/${id}`);

export default api;
