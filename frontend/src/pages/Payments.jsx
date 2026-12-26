import React, { useState, useEffect, useMemo } from 'react';
import {
  getPayments,
  deletePayment,
  createPayment,
  createAccountTransfer,
  updatePayment,
  getQuotes,
  getContracts,
  getPaymentAccounts
} from '../services/api';
import Header from '../components/Header';
import Table from '../components/Table';
import Modal from '../components/Modal';
import FormInput from '../components/FormInput';
import FormSelect from '../components/FormSelect';
import Button from '../components/Button';
import Loading from '../components/Loading';
import Toast from '../components/Toast';
import jsPDF from 'jspdf';
import { FileDown, ArrowLeftRight } from 'lucide-react';
import { matchesAmountSearch } from '../utils/matchesAmountSearch';
import { formatDateLocal, toYmdLocal } from '../utils/formatDateLocal';
import { BUSINESS_UNIT_OPTIONS, unitFromContract } from '../utils/businessUnits';

/** Primer y último día del mes local (YYYY-MM-DD). */
const getCalendarMonthRange = (d = new Date()) => {
  const y = d.getFullYear();
  const m = d.getMonth();
  const pad = (n) => String(n).padStart(2, '0');
  const start = `${y}-${pad(m + 1)}-01`;
  const lastDay = new Date(y, m + 1, 0).getDate();
  const end = `${y}-${pad(m + 1)}-${lastDay}`;
  return { start, end };
};

const splitLineEmpty = (accountId = '', contractId = '') => ({
  payment_account_id: accountId ? String(accountId) : '',
  business_unit: '',
  amount: '',
  contract_id: contractId ? String(contractId) : ''
});

const parseAmountToCents = (raw) =>
  Math.round((parseFloat(String(raw ?? '').replace(',', '.')) || 0) * 100);

const distributeCentsEvenly = (totalCents, n) => {
  if (n < 1) return [];
  const t = Math.max(0, Math.round(Number(totalCents)));
  const q = Math.floor(t / n);
  const r = t % n;
  return Array.from({ length: n }, (_, i) => q + (i < r ? 1 : 0));
};

const formatPaymentAccountOpt = (a) => ({
  value: a.id,
  label: `${a.account_name} (${a.bank_name || '—'})`
});

/** Texto searchable en filtros de cuentas (alineado con Egresos). */
const paymentAccountMatchesQuery = (a, qNorm) => {
  if (!qNorm) return true;
  const blob = [
    a.account_name,
    a.account_code,
    a.bank_name,
    a.business_unit,
    a.account_type,
    a.notes
  ]
    .filter((x) => x != null && String(x).trim() !== '')
    .map((x) => String(x).toLowerCase())
    .join(' ');
  return blob.includes(qNorm) || String(a.id).includes(qNorm);
};

/** Opciones `{ value, label }`; conserva IDs ya elegidos fuera del filtro. */
const filteredPaymentAccountOpts = (accounts, searchRaw, preserveIds) => {
  const q = searchRaw.trim().toLowerCase();
  let filtered = accounts
    .filter((a) => paymentAccountMatchesQuery(a, q))
    .map(formatPaymentAccountOpt);
  const have = new Set(filtered.map((o) => String(o.value)));
  for (const pid of preserveIds) {
    if (!pid || have.has(String(pid))) continue;
    const acc = accounts.find((x) => String(x.id) === String(pid));
    if (acc) {
      filtered = [formatPaymentAccountOpt(acc), ...filtered];
      have.add(String(pid));
    }
  }
  return filtered;
};

const Payments = () => {
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [transferForm, setTransferForm] = useState({
    fromAccountId: '',
    toAccountId: '',
    amount: '',
    businessUnit: '',
    transferDate: new Date().toISOString().split('T')[0],
    note: ''
  });
  const [editingPayment, setEditingPayment] = useState(null);
  const [quotes, setQuotes] = useState([]);
  const [contracts, setContracts] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [incomeModalAccountSearch, setIncomeModalAccountSearch] = useState('');
  const [refreshingContracts, setRefreshingContracts] = useState(false);
  const [transferModalAccountSearch, setTransferModalAccountSearch] = useState('');

  const [sourceSearch, setSourceSearch] = useState('');
  const [tableSearch, setTableSearch] = useState('');
  const [{ start: payDateFrom, end: payDateTo }, setPayDateRange] = useState(getCalendarMonthRange);
  const [formData, setFormData] = useState({
    sourceType: 'quote', // 'quote' | 'contract' | 'none'
    sourceId: '',
    paymentType: 'Parcial',
    amount: '',
    paymentMethod: 'Efectivo',
    accountId: '',
    businessUnit: '',
    paymentDate: new Date().toISOString().split('T')[0],
    invoiceNumber: ''
  });
  const [splitIncomeMode, setSplitIncomeMode] = useState(false);
  const [splitLines, setSplitLines] = useState(() => [splitLineEmpty(), splitLineEmpty()]);
  const [splitContractSearch, setSplitContractSearch] = useState('');

  useEffect(() => {
    fetchPayments();
    fetchQuotes();
    fetchContracts();
    fetchAccounts();
  }, []);

  const fetchQuotes = async () => {
    try {
      const response = await getQuotes();
      setQuotes(response.data.data);
    } catch (error) {
      console.error('Error fetching quotes:', error);
    }
  };

  const fetchContracts = async ({ notify = false } = {}) => {
    try {
      setRefreshingContracts(true);
      const response = await getContracts();
      setContracts(response.data.data || []);
      if (notify) {
        setToast({ message: 'Lista de contratos actualizada', type: 'success' });
      }
    } catch (error) {
      console.error('Error fetching contracts:', error);
      if (notify) {
        setToast({ message: 'No se pudieron actualizar los contratos', type: 'error' });
      }
    } finally {
      setRefreshingContracts(false);
    }
  };

  const refreshContracts = () => fetchContracts({ notify: true });

  const fetchAccounts = async () => {
    try {
      const response = await getPaymentAccounts();
      setAccounts(response.data.data);
    } catch (error) {
      console.error('Error fetching accounts:', error);
    }
  };

  const fetchPayments = async () => {
    try {
      setLoading(true);
      const response = await getPayments();
      setPayments(response.data.data);
    } catch (error) {
      setToast({ message: 'Error al cargar pagos', type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  const openTransferModal = () => {
    setTransferModalAccountSearch('');
    setTransferForm({
      fromAccountId: '',
      toAccountId: '',
      amount: '',
      businessUnit: '',
      transferDate: new Date().toISOString().split('T')[0],
      note: ''
    });
    setIsTransferModalOpen(true);
  };

  const handleSubmitTransfer = async (e) => {
    e.preventDefault();
    const fromId = parseInt(transferForm.fromAccountId, 10);
    const toId = parseInt(transferForm.toAccountId, 10);
    if (!fromId || !toId || fromId === toId) {
      setToast({ message: 'Seleccione dos cuentas distintas', type: 'error' });
      return;
    }
    const amt = parseFloat(transferForm.amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setToast({ message: 'Indique un monto válido', type: 'error' });
      return;
    }
    if (!transferForm.businessUnit) {
      setToast({ message: 'Seleccione la unidad de negocio', type: 'error' });
      return;
    }
    try {
      await createAccountTransfer({
        from_account_id: fromId,
        to_account_id: toId,
        amount: amt,
        business_unit: transferForm.businessUnit,
        transfer_date: transferForm.transferDate,
        note: transferForm.note || null
      });
      setToast({ message: 'Transferencia registrada (egreso en origen, ingreso en destino)', type: 'success' });
      setIsTransferModalOpen(false);
      setTransferModalAccountSearch('');
      fetchPayments();
    } catch (error) {
      console.error('Error transfer:', error);
      setToast({
        message: error.response?.data?.error || 'Error al registrar transferencia',
        type: 'error'
      });
    }
  };

  const handleDelete = async (payment) => {
    const msg =
      payment.payment_type === 'Transferencia interna'
        ? '¿Eliminar esta transferencia? También se eliminará el egreso vinculado en la cuenta origen.'
        : '¿Está seguro de eliminar este pago?';
    if (window.confirm(msg)) {
      try {
        await deletePayment(payment.id);
        setToast({ message: 'Pago eliminado exitosamente', type: 'success' });
        fetchPayments();
      } catch (error) {
        setToast({ message: 'Error al eliminar pago', type: 'error' });
      }
    }
  };

  const totalAmountCents = parseAmountToCents(formData.amount);
  const splitDistributedCents = splitLines.reduce((s, ln) => s + parseAmountToCents(ln.amount), 0);
  const splitLinesReady = splitLines.filter(
    (l) =>
      String(l.payment_account_id || '').trim() &&
      String(l.business_unit || '').trim() &&
      l.amount !== '' &&
      l.amount != null
  );
  const splitSumOk =
    !splitIncomeMode ||
    editingPayment ||
    (splitLinesReady.length >= 2 &&
      Math.abs(splitDistributedCents - totalAmountCents) <= 1 &&
      totalAmountCents > 0);

  const resetSplit = () => {
    setSplitIncomeMode(false);
    setSplitLines([splitLineEmpty(), splitLineEmpty()]);
    setSplitContractSearch('');
  };

  const applyEqualSplit = () => {
    if (!splitIncomeMode || splitLines.length < 1) return;
    const c = totalAmountCents;
    if (c <= 0) {
      setToast({ message: 'Indique primero el monto total del ingreso', type: 'error' });
      return;
    }
    const parts = distributeCentsEvenly(c, splitLines.length);
    setSplitLines((prev) =>
      prev.map((ln, i) => ({ ...ln, amount: (parts[i] / 100).toFixed(2) }))
    );
  };

  const addSplitLine = () =>
    setSplitLines((prev) => [
      ...prev,
      splitLineEmpty(
        formData.accountId,
        formData.sourceType === 'contract' ? formData.sourceId : ''
      )
    ]);

  const removeSplitLine = (idx) => {
    setSplitLines((prev) =>
      prev.length <= 2 ? prev : prev.filter((_, i) => i !== idx)
    );
  };

  const updateSplitLine = (idx, field, value) => {
    setSplitLines((prev) =>
      prev.map((ln, i) => (i === idx ? { ...ln, [field]: value } : ln))
    );
  };

  const updateSplitContract = (idx, contractId) => {
    const contract = contracts.find((c) => String(c.id) === String(contractId));
    const unit = unitFromContract(contract);
    setSplitLines((prev) =>
      prev.map((ln, i) =>
        i === idx
          ? {
              ...ln,
              contract_id: contractId,
              business_unit: unit || ln.business_unit
            }
          : ln
      )
    );
  };

  const onToggleSplitIncome = (checked) => {
    setSplitIncomeMode(checked);
    if (checked) {
      const accountId = formData.accountId;
      const contractId = formData.sourceType === 'contract' ? formData.sourceId : '';
      const first = splitLineEmpty(accountId, contractId);
      const second = splitLineEmpty(accountId, contractId);
      if (contractId) {
        const unit = unitFromContract(
          contracts.find((c) => String(c.id) === String(contractId))
        );
        if (unit) {
          first.business_unit = unit;
          second.business_unit = unit;
        }
      }
      setSplitLines([first, second]);
    }
  };

  const applySplitAccountToAll = (accountId) => {
    setFormData((prev) => ({ ...prev, accountId }));
    setSplitLines((prev) =>
      prev.map((ln) => ({ ...ln, payment_account_id: accountId }))
    );
  };

  const handleOpenModal = () => {
    setEditingPayment(null);
    setSourceSearch('');
    setIncomeModalAccountSearch('');
    resetSplit();
    setFormData({
      sourceType: 'quote',
      sourceId: '',
      paymentType: 'Parcial',
      amount: '',
      paymentMethod: 'Efectivo',
      accountId: '',
      businessUnit: '',
      paymentDate: new Date().toISOString().split('T')[0],
      invoiceNumber: ''
    });
    fetchContracts();
    setIsModalOpen(true);
  };

  const handleEdit = (payment) => {
    let sourceType = 'none';
    let sourceId = '';

    if (payment.contract_id) {
      sourceType = 'contract';
      sourceId = String(payment.contract_id);
    } else {
      try {
        const notesData = JSON.parse(payment.notes || '{}');
        if (notesData.quote_id) {
          sourceType = 'quote';
          sourceId = String(notesData.quote_id);
        }
      } catch {}
    }

    setEditingPayment(payment);
    setIncomeModalAccountSearch('');
    fetchContracts();
    resetSplit();
    setFormData({
      sourceType: sourceType,
      sourceId: String(sourceId),
      paymentType: payment.payment_type || 'Parcial',
      amount: payment.amount || '',
      paymentMethod: payment.payment_method || 'Efectivo',
      accountId: payment.payment_account_id || '',
      businessUnit: payment.business_unit || '',
      paymentDate: payment.payment_date ? payment.payment_date.split('T')[0] : new Date().toISOString().split('T')[0],
      invoiceNumber: payment.invoice_number || ''
    });
    setIsModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!splitIncomeMode && formData.sourceType !== 'none' && !formData.sourceId) {
      setToast({
        message: 'Seleccione una cotización o un contrato',
        type: 'error'
      });
      return;
    }

    try {
      const additionalNotes =
        formData.sourceType === 'quote' && formData.sourceId
          ? JSON.stringify({ quote_id: formData.sourceId })
          : null;

      const paymentData = {
        contract_id:
          formData.sourceType === 'contract' ? formData.sourceId : null,
        contract_number: null,
        payment_type: formData.paymentType,
        amount: parseFloat(formData.amount),
        payment_method: formData.paymentMethod,
        payment_account_id: formData.accountId || null,
        business_unit: formData.businessUnit || null,
        payment_date: formData.paymentDate,
        invoice_number: formData.invoiceNumber || null,
        iva_amount: null,
        notes: additionalNotes
      };

      let savedPayment;
      let created = null;
      if (editingPayment) {
        // Update existing payment
        const response = await updatePayment(editingPayment.id, paymentData);
        savedPayment = response.data.data;
        setToast({ message: 'Pago actualizado exitosamente', type: 'success' });
      } else if (splitIncomeMode) {
        if (splitLinesReady.length < 2) {
          setToast({
            message: 'En reparto, indique al menos dos líneas con cuenta, unidad e importe.',
            type: 'error'
          });
          return;
        }
        if (Math.abs(splitDistributedCents - totalAmountCents) > 1 || totalAmountCents <= 0) {
          setToast({
            message: 'Los importes del reparto deben sumar exactamente el monto total.',
            type: 'error'
          });
          return;
        }
        const response = await createPayment({
          ...paymentData,
          splits: splitLinesReady.map((l) => ({
            payment_account_id: parseInt(String(l.payment_account_id), 10),
            business_unit: l.business_unit,
            amount: parseAmountToCents(l.amount) / 100,
            contract_id: l.contract_id ? parseInt(String(l.contract_id), 10) : null
          }))
        });
        created = response.data.data;
        savedPayment = Array.isArray(created) ? created[0] : created;
        setToast({
          message: Array.isArray(created)
            ? `${created.length} ingresos registrados con el reparto.`
            : 'Pago registrado exitosamente',
          type: 'success'
        });
      } else {
        // Create new payment
        const response = await createPayment(paymentData);
        savedPayment = response.data.data;
        setToast({ message: 'Pago registrado exitosamente', type: 'success' });
      }
      
      setIsModalOpen(false);
      setEditingPayment(null);
      setIncomeModalAccountSearch('');
      resetSplit();
      fetchPayments();
      
      // Generate receipt automatically
      await generateReceipt(savedPayment, Array.isArray(created) ? created : null);
    } catch (error) {
      console.error('Error saving payment:', error);
      setToast({
        message: error.response?.data?.error || 'Error al guardar pago',
        type: 'error'
      });
    }
  };

  const generateReceipt = async (payment, splitRows = null) => {
    try {
      let serviceData = null;
      let sourceId = null;
      let sourceTypeForReceipt = 'none';
      const splitContractIds = Array.isArray(splitRows)
        ? [...new Set(splitRows.map((r) => r.contract_id).filter(Boolean))]
        : [];

      try {
        const notesData = JSON.parse(payment.notes || '{}');
        if (notesData.quote_id) {
          sourceId = notesData.quote_id;
          sourceTypeForReceipt = 'quote';
        }
      } catch {}

      if (!sourceId && payment.contract_id) {
        sourceId = payment.contract_id;
        sourceTypeForReceipt = 'contract';
      }

      if (sourceTypeForReceipt === 'quote' && sourceId) {
        const quote = quotes.find(q => q.id === parseInt(sourceId));
        if (quote) {
          serviceData = {
            type: 'Cotización',
            number: quote.id || '',
            client: quote.client_name || 'N/A',
            origin: quote.origin || '',
            destination: quote.destination || '',
            startDate: quote.start_date || '',
            endDate: quote.end_date || '',
            totalAmount: quote.total_amount || 0
          };
        }
      } else if (sourceTypeForReceipt === 'contract' && sourceId) {
        const contract = contracts.find(c => c.id === parseInt(sourceId));
        if (contract) {
          serviceData = {
            type: 'Contrato',
            number: contract.contract_number || '',
            client: contract.client_name || 'N/A',
            startDate: contract.start_date || '',
            endDate: contract.end_date || '',
            totalAmount: contract.total_amount || 0
          };
        }
      }

      if (!serviceData && splitContractIds.length > 1) {
        const labels = splitContractIds
          .map((id) => contracts.find((c) => c.id === parseInt(id, 10))?.contract_number)
          .filter(Boolean);
        serviceData = {
          type: 'Varios contratos',
          number: labels.join(', ') || '—',
          client: '—',
          startDate: '',
          endDate: '',
          totalAmount: parseFloat(formData.amount) || payment.amount
        };
      }

      if (!serviceData) {
        serviceData = {
          type: sourceTypeForReceipt === 'none' ? 'Otro ingreso' : 'Servicio',
          number: '—',
          client: '—',
          startDate: '',
          endDate: '',
          totalAmount: payment.amount
        };
      }

      const account = accounts.find(a => a.id === parseInt(formData.accountId));

      // Create PDF
      const doc = new jsPDF();
      
      // Header
      doc.setFontSize(20);
      doc.setFont(undefined, 'bold');
      doc.text('RECIBO DE PAGO', 105, 20, { align: 'center' });
      
      // Company info (you can customize this)
      doc.setFontSize(10);
      doc.setFont(undefined, 'normal');
      doc.text('Recorriendo Kilómetros', 105, 30, { align: 'center' });
      doc.text('Transporte Turístico', 105, 35, { align: 'center' });
      
      // Receipt number and date
      doc.setFontSize(12);
      doc.text(`Folio: ${payment.id || 'N/A'}`, 20, 50);
      doc.text(`Fecha: ${formatDate(formData.paymentDate)}`, 20, 57);
      
      // Line separator
      doc.line(20, 65, 190, 65);
      
      // Service Information
      doc.setFontSize(14);
      doc.setFont(undefined, 'bold');
      doc.text('INFORMACIÓN DEL SERVICIO', 20, 75);
      
      doc.setFontSize(11);
      doc.setFont(undefined, 'normal');
      let yPos = 85;
      doc.text(`Tipo: ${serviceData.type}`, 20, yPos);
      doc.text(`Número: ${serviceData.number}`, 20, yPos + 7);
      doc.text(`Cliente: ${serviceData.client}`, 20, yPos + 14);
      
      if (serviceData.origin && serviceData.destination) {
        doc.text(`Ruta: ${serviceData.origin} → ${serviceData.destination}`, 20, yPos + 21);
        yPos += 7;
      }
      
      doc.text(`Fecha Servicio: ${formatDate(serviceData.startDate)} - ${formatDate(serviceData.endDate)}`, 20, yPos + 21);
      doc.text(`Monto Total Servicio: ${formatCurrency(serviceData.totalAmount)}`, 20, yPos + 28);
      
      // Line separator
      yPos += 40;
      doc.line(20, yPos, 190, yPos);
      
      // Payment Information
      yPos += 10;
      doc.setFontSize(14);
      doc.setFont(undefined, 'bold');
      doc.text('INFORMACIÓN DEL PAGO', 20, yPos);
      
      yPos += 10;
      doc.setFontSize(11);
      doc.setFont(undefined, 'normal');
      doc.text(`Tipo de Pago: ${formData.paymentType}`, 20, yPos);
      doc.text(`Método de Pago: ${formData.paymentMethod}`, 20, yPos + 7);
      doc.text(`Cuenta: ${account?.account_name || 'N/A'}`, 20, yPos + 14);
      if (formData.invoiceNumber) {
        doc.text(`Factura: ${formData.invoiceNumber}`, 20, yPos + 21);
        yPos += 7;
      }
      
      // Amount box
      yPos += 30;
      doc.setDrawColor(0);
      doc.setFillColor(240, 240, 240);
      doc.rect(20, yPos, 170, 20, 'F');
      doc.setFontSize(16);
      doc.setFont(undefined, 'bold');
      doc.text(`MONTO PAGADO: ${formatCurrency(parseFloat(formData.amount))}`, 105, yPos + 13, { align: 'center' });
      
      // Footer
      yPos += 35;
      doc.setFontSize(10);
      doc.setFont(undefined, 'italic');
      doc.text('Gracias por su pago', 105, yPos, { align: 'center' });
      doc.text(`Recibo generado el ${new Date().toLocaleDateString('es-MX', { year: 'numeric', month: 'long', day: 'numeric' })}`, 105, yPos + 7, { align: 'center' });
      
      // Save PDF
      doc.save(`Recibo_${payment.id}_${formData.paymentDate}.pdf`);
      
    } catch (error) {
      console.error('Error generating receipt:', error);
      setToast({ message: 'Pago guardado pero error al generar recibo', type: 'warning' });
    }
  };

  const formatCurrency = (amount) => {
    return new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency: 'MXN'
    }).format(amount || 0);
  };

  const formatDate = (date) => formatDateLocal(date);

  const paymentsInDateRange = useMemo(() => {
    const DATE = /^\d{4}-\d{2}-\d{2}$/;
    if (!DATE.test(payDateFrom) || !DATE.test(payDateTo)) return payments;
    let a = payDateFrom;
    let b = payDateTo;
    if (a > b) {
      const t = a;
      a = b;
      b = t;
    }
    return payments.filter((p) => {
      const d = toYmdLocal(p.payment_date);
      return d && d >= a && d <= b;
    });
  }, [payments, payDateFrom, payDateTo]);

  const filteredPayments = useMemo(() => {
    const base = paymentsInDateRange;
    if (!tableSearch.trim()) return base;
    const q = tableSearch.toLowerCase().trim();
    return base.filter((p) => {
      if (matchesAmountSearch(tableSearch.trim(), p.amount)) return true;

      let notesData = {};
      try {
        notesData = JSON.parse(p.notes || '{}');
      } catch {}

      if (p.payment_type === 'Transferencia interna') {
        try {
          const n = JSON.parse(p.notes || '{}');
          const fromLabel = (n.transfer_from_name || '').toLowerCase();
          const fromAcc = accounts.find((a) => a.id === n.transfer_from_account_id);
          const fromSearch = (fromAcc?.account_name || fromLabel || '').toLowerCase();
          return (
            q.includes('transfer') ||
            q.includes('traspaso') ||
            fromSearch.includes(q)
          );
        } catch {
          return q.includes('transfer') || q.includes('traspaso');
        }
      }

      if (notesData.quote_id) {
        const quote = quotes.find((qu) => qu.id === parseInt(notesData.quote_id, 10));
        if (quote) {
          return (
            String(notesData.quote_id).includes(q) ||
            (quote.client_name || '').toLowerCase().includes(q) ||
            (quote.quote_number || '').toLowerCase().includes(q)
          );
        }
      }

      if (!p.contract_id) {
        return (
          q.includes('otro') ||
          q.includes('sin contrato') ||
          q.includes('ingreso')
        );
      }

      const contract = contracts.find(c => c.id === p.contract_id);
      const contractNum = p.contract_number || contract?.contract_number || '';
      const clientName = contract?.client_name || p.client_name || '';
      return (
        contractNum.toLowerCase().includes(q) ||
        contractNum.includes(q) ||
        clientName.toLowerCase().includes(q)
      );
    });
  }, [paymentsInDateRange, tableSearch, quotes, contracts, accounts]);

  const paymentsTableTotal = useMemo(
    () => filteredPayments.reduce((s, p) => s + (parseFloat(p.amount) || 0), 0),
    [filteredPayments]
  );

  const incomeAccountDropdownOptions = useMemo(
    () =>
      filteredPaymentAccountOpts(accounts, incomeModalAccountSearch, [
        formData.accountId,
        ...splitLines.map((ln) => ln.payment_account_id)
      ]),
    [accounts, incomeModalAccountSearch, formData.accountId, splitLines]
  );

  const splitContractOptions = useMemo(() => {
    const q = splitContractSearch.trim().toLowerCase();
    const selected = new Set(
      splitLines.map((ln) => String(ln.contract_id || '')).filter(Boolean)
    );
    const opts = contracts.map((contract) => ({
      value: String(contract.id),
      label: `${contract.contract_number || ''} - ${contract.client_name || 'Sin cliente'}`
    }));
    const filtered = !q
      ? opts
      : opts.filter(
          (opt) =>
            selected.has(String(opt.value)) ||
            opt.label.toLowerCase().includes(q) ||
            String(opt.value).includes(q)
        );
    return [{ value: '', label: 'Sin contrato' }, ...filtered];
  }, [contracts, splitContractSearch, splitLines]);

  const transferAccountDropdownOptions = useMemo(
    () =>
      filteredPaymentAccountOpts(accounts, transferModalAccountSearch, [
        transferForm.fromAccountId,
        transferForm.toAccountId
      ]),
    [
      accounts,
      transferModalAccountSearch,
      transferForm.fromAccountId,
      transferForm.toAccountId
    ]
  );

  const columns = [
        { 
      header: 'Contrato', 
      render: (row) => {
        if (row.payment_type === 'Transferencia interna') {
          let n = {};
          try {
            n = JSON.parse(row.notes || '{}');
          } catch {}
          const fromName =
            n.transfer_from_name ||
            accounts.find((a) => a.id === n.transfer_from_account_id)?.account_name ||
            '—';
          const toName =
            n.transfer_to_name ||
            accounts.find((a) => a.id === row.payment_account_id)?.account_name ||
            row.account_name ||
            '—';
          return (
            <div className="flex flex-col gap-0.5">
              <span className="font-medium text-indigo-800">Traspaso entre cuentas</span>
              <span className="text-xs text-gray-600">
                Desde: {fromName} → Hacia: {toName}
              </span>
              {n.user_note && (
                <span className="text-xs text-gray-500 italic">{n.user_note}</span>
              )}
            </div>
          );
        }
        try {
          const notesData = JSON.parse(row.notes || '{}');
          if (notesData.quote_id) {
            const quote = quotes.find(q => q.id === parseInt(notesData.quote_id));
            const label = `Cotización #${notesData.quote_id}`;
            const client = quote?.client_name || '-';
            const date = quote?.start_date ? formatDate(quote.start_date) : '-';
            return (
              <div className="flex flex-col gap-0.5">
                <span className="font-medium">{label}</span>
                <span className="text-xs text-gray-500">{client}</span>
                <span className="text-xs text-gray-500">{date}</span>
              </div>
            );
          }
        } catch {}
        if (!row.contract_id && row.payment_type !== 'Transferencia interna') {
          return (
            <div className="flex flex-col gap-0.5">
              <span className="font-medium text-gray-700">Otro ingreso</span>
              <span className="text-xs text-gray-500">Sin contrato ni cotización</span>
            </div>
          );
        }
        const contract = contracts.find(c => c.id === row.contract_id);
        const label = row.contract_number ? `Contrato ${row.contract_number}` : (contract?.contract_number ? `Contrato ${contract.contract_number}` : 'N/A');
        const client = contract?.client_name || row.client_name || '-';
        const date = (contract?.start_date || row.start_date) ? formatDate(contract?.start_date || row.start_date) : '-';
        return (
          <div className="flex flex-col gap-0.5">
            <span className="font-medium">{label}</span>
            <span className="text-xs text-gray-500">{client}</span>
            <span className="text-xs text-gray-500">{date}</span>
          </div>
        );
      }
    },
    { header: 'Tipo', accessor: 'payment_type' },
    { header: 'Monto', render: (row) => formatCurrency(row.amount) },
    { header: 'Método', accessor: 'payment_method' },
    { header: 'Cuenta', accessor: 'account_name' },
    { header: 'Unidad', accessor: 'business_unit' },
    { header: 'Fecha', render: (row) => formatDate(row.payment_date) },
    { header: 'Factura', accessor: 'invoice_number' }
  ];

  const getSourceOptions = () => {
    if (formData.sourceType === 'none') return [];

    const search = (sourceSearch || '').toLowerCase().trim();
    const filterBySearch = (item, label) =>
      !search || label.toLowerCase().includes(search) || String(item.value).includes(search);

    if (formData.sourceType === 'quote') {
      return quotes
        .map(quote => ({
          value: quote.id,
          label: `#${quote.id} - ${quote.client_name || 'Sin cliente'} (${formatCurrency(quote.total_amount)})`
        }))
        .filter(opt => filterBySearch(opt, opt.label));
    } else {
      return contracts
        .map(contract => ({
          value: contract.id,
          label: `${contract.contract_number || ''} - ${contract.client_name || 'Sin cliente'} (${formatCurrency(contract.total_amount)})`
        }))
        .filter(opt => filterBySearch(opt, opt.label));
    }
  };

  if (loading) return <Loading />;

  return (
    <div className="p-6">
      <Header title="Ingresos" buttonText="+ Registrar Ingreso" onButtonClick={handleOpenModal}>
        <Button type="button" variant="secondary" onClick={openTransferModal}>
          <span className="inline-flex items-center gap-2">
            <ArrowLeftRight size={18} />
            Transferencia entre cuentas
          </span>
        </Button>
      </Header>

      <div className="mb-4 flex flex-wrap items-end gap-4 p-4 bg-white rounded-lg border border-gray-200">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">Desde</label>
          <input
            type="date"
            value={payDateFrom}
            onChange={(e) => setPayDateRange((r) => ({ ...r, start: e.target.value }))}
            className="border border-gray-300 rounded-lg px-3 py-2 text-sm min-h-[40px]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">Hasta</label>
          <input
            type="date"
            value={payDateTo}
            onChange={(e) => setPayDateRange((r) => ({ ...r, end: e.target.value }))}
            className="border border-gray-300 rounded-lg px-3 py-2 text-sm min-h-[40px]"
          />
        </div>
        <button
          type="button"
          onClick={() => setPayDateRange(getCalendarMonthRange())}
          className="px-3 py-2 text-sm font-medium text-blue-600 hover:underline"
        >
          Mes en curso
        </button>
        <button
          type="button"
          onClick={() => setPayDateRange({ start: '', end: '' })}
          className="px-3 py-2 text-sm font-medium text-gray-600 hover:underline"
        >
          Sin filtro de fechas
        </button>
        <div className="ml-auto rounded-lg bg-green-50 border border-green-100 px-4 py-2 min-w-[180px]">
          <p className="text-xs text-green-800">Total en tabla</p>
          <p className="text-lg font-bold text-green-900 tabular-nums">
            {formatCurrency(paymentsTableTotal)}
          </p>
          <p className="text-xs text-green-800/80 mt-0.5">
            {filteredPayments.length} registro{filteredPayments.length === 1 ? '' : 's'}
            {tableSearch.trim() ? ' (con búsqueda)' : ''}
          </p>
        </div>
      </div>

      <div className="mb-4">
        <input
          type="text"
          placeholder="Contrato, cliente, transferencia o monto (ej. 1500 o 1500.50)..."
          value={tableSearch}
          onChange={(e) => setTableSearch(e.target.value)}
          className="w-full md:w-96 border border-gray-300 rounded-lg px-4 py-2 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
        />
        {payDateFrom && payDateTo && !tableSearch && (
          <p className="mt-2 text-sm text-gray-600">
            Ingresos con fecha de pago entre {payDateFrom} y {payDateTo}.
          </p>
        )}
        {!(payDateFrom && payDateTo) && !tableSearch && (
          <p className="mt-2 text-sm text-gray-600">
            Sin rango: se muestran todos los ingresos cargados.
          </p>
        )}
        {tableSearch && (
          <p className="mt-2 text-sm text-gray-600">
            Mostrando {filteredPayments.length} de {paymentsInDateRange.length} en el periodo
            {paymentsInDateRange.length !== payments.length ? ` (${payments.length} en total)` : ''}
          </p>
        )}
      </div>

      <Table
        columns={columns}
        data={filteredPayments}
        onEdit={handleEdit}
        canEditRow={(row) => row.payment_type !== 'Transferencia interna'}
        onDelete={handleDelete}
      />

      {/* Payment Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setEditingPayment(null);
          setIncomeModalAccountSearch('');
          resetSplit();
        }}
        title={editingPayment ? "Editar Pago" : "Registrar Nuevo Pago"}
        size={splitIncomeMode && !editingPayment ? 'xl' : 'lg'}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Source Type Selection */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Origen del Pago
            </label>
            <div className="flex flex-wrap gap-4">
              <label className="flex items-center">
                <input
                  type="radio"
                  value="quote"
                  checked={formData.sourceType === 'quote'}
                  onChange={(e) => {
                    setSourceSearch('');
                    setFormData({ ...formData, sourceType: e.target.value, sourceId: '' });
                  }}
                  className="mr-2"
                />
                Cotización
              </label>
              <label className="flex items-center">
                <input
                  type="radio"
                  value="contract"
                  checked={formData.sourceType === 'contract'}
                  onChange={(e) => {
                    setSourceSearch('');
                    setFormData({ ...formData, sourceType: e.target.value, sourceId: '' });
                  }}
                  className="mr-2"
                />
                Contrato
              </label>
              <label className="flex items-center">
                <input
                  type="radio"
                  value="none"
                  checked={formData.sourceType === 'none'}
                  onChange={(e) => {
                    setSourceSearch('');
                    setFormData({ ...formData, sourceType: e.target.value, sourceId: '' });
                  }}
                  className="mr-2"
                />
                Otro (sin contrato ni cotización)
              </label>
            </div>
          </div>

          {formData.sourceType !== 'none' && (
            <>
              {/* Search / Lookup */}
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="block text-sm font-medium text-gray-700">
                    Buscar {formData.sourceType === 'quote' ? 'cotización' : 'contrato'}
                  </label>
                  {formData.sourceType === 'contract' ? (
                    <button
                      type="button"
                      onClick={refreshContracts}
                      disabled={refreshingContracts}
                      className="text-xs font-medium text-blue-700 hover:text-blue-900 disabled:opacity-50"
                    >
                      {refreshingContracts ? 'Actualizando…' : 'Actualizar contratos'}
                    </button>
                  ) : null}
                </div>
                <input
                  type="text"
                  placeholder={formData.sourceType === 'quote'
                    ? 'Escribe #, número o nombre del cliente...'
                    : 'Escribe número de contrato o nombre del cliente...'}
                  value={sourceSearch}
                  onChange={(e) => setSourceSearch(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
              </div>

              {/* Source Selection */}
              <div>
                <FormSelect
                  label={formData.sourceType === 'quote' ? 'Seleccionar Cotización' : 'Seleccionar Contrato'}
                  value={formData.sourceId}
                  onChange={(e) => {
                    const sourceId = e.target.value;
                    const next = { ...formData, sourceId };
                    if (formData.sourceType === 'contract') {
                      const contract = contracts.find((c) => String(c.id) === String(sourceId));
                      const unit = unitFromContract(contract);
                      if (unit) next.businessUnit = unit;
                    }
                    setFormData(next);
                  }}
                  options={getSourceOptions()}
                  required={!splitIncomeMode}
                />
                {sourceSearch && getSourceOptions().length === 0 && (
                  <div className="mt-1">
                    <p className="text-sm text-amber-600">
                      No se encontraron {formData.sourceType === 'quote' ? 'cotizaciones' : 'contratos'}. Intenta con otro término.
                    </p>
                    {formData.sourceType === 'contract' ? (
                      <button
                        type="button"
                        onClick={refreshContracts}
                        disabled={refreshingContracts}
                        className="mt-1 text-xs font-medium text-blue-700 hover:text-blue-900 disabled:opacity-50"
                      >
                        {refreshingContracts ? 'Actualizando…' : 'Actualizar lista de contratos'}
                      </button>
                    ) : null}
                  </div>
                )}
              </div>
            </>
          )}

          {formData.sourceType === 'none' && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-sm text-slate-700">
              <p className="font-medium text-slate-900 mb-1">Ingreso general</p>
              <p>
                El pago no quedará vinculado a un contrato ni a una cotización. Útil para cobros, anticipos
                u otros ingresos que no correspondan a un servicio catalogado.
              </p>
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            {/* Payment Type */}
            <FormSelect
              label="Tipo de Pago"
              value={formData.paymentType}
              onChange={(e) => setFormData({ ...formData, paymentType: e.target.value })}
              options={[
                { value: 'Parcial', label: 'Parcial' },
                { value: 'Total', label: 'Total' },
                { value: 'Anticipo', label: 'Anticipo' },
                { value: 'Liquidación', label: 'Liquidación' }
              ]}
              required
            />

            {/* Amount */}
            <FormInput
              label="Monto"
              type="number"
              step="0.01"
              value={formData.amount}
              onChange={(e) => setFormData({ ...formData, amount: e.target.value })}
              placeholder="0.00"
              required
            />
          </div>

          <FormSelect
            label="Método de Pago"
            value={formData.paymentMethod}
            onChange={(e) => setFormData({ ...formData, paymentMethod: e.target.value })}
            options={[
              { value: 'Efectivo', label: 'Efectivo' },
              { value: 'Transferencia', label: 'Transferencia' },
              { value: 'Tarjeta', label: 'Tarjeta' },
              { value: 'Cheque', label: 'Cheque' },
              { value: 'Depósito', label: 'Depósito' }
            ]}
            required
          />

          {!editingPayment && (
            <label className="flex items-start gap-2 rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={splitIncomeMode}
                onChange={(e) => onToggleSplitIncome(e.target.checked)}
              />
              <span>
                <span className="font-medium text-gray-900">Dividir entre varias unidades</span>
                <span className="block text-gray-600 mt-0.5">
                  Un solo cobro: misma cuenta o varias, y por línea contrato, unidad e importe. El ingreso puede quedar en varios contratos. La suma debe ser el monto total.
                </span>
              </span>
            </label>
          )}

          <div>
            <label
              htmlFor="income-modal-account-search"
              className="block text-sm font-medium text-gray-700 mb-1"
            >
              Buscar cuenta (filtra el listado)
            </label>
            <input
              id="income-modal-account-search"
              type="search"
              placeholder="Nombre, código, banco…"
              value={incomeModalAccountSearch}
              onChange={(e) => setIncomeModalAccountSearch(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent mb-2"
            />
            {incomeModalAccountSearch.trim() && incomeAccountDropdownOptions.length === 0 && (
              <p className="mt-1 text-sm text-amber-600 mb-2">
                No se encontraron cuentas con ese criterio.
              </p>
            )}
          </div>

          {splitIncomeMode && !editingPayment ? (
            <>
              <FormSelect
                label="Cuenta (se usa en todas las líneas)"
                value={formData.accountId}
                onChange={(e) => applySplitAccountToAll(e.target.value)}
                options={incomeAccountDropdownOptions}
              />
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label
                    htmlFor="income-split-contract-search"
                    className="block text-sm font-medium text-gray-700"
                  >
                    Buscar contrato (filtra el listado de cada línea)
                  </label>
                  <button
                    type="button"
                    onClick={refreshContracts}
                    disabled={refreshingContracts}
                    className="text-xs font-medium text-blue-700 hover:text-blue-900 disabled:opacity-50"
                  >
                    {refreshingContracts ? 'Actualizando…' : 'Actualizar contratos'}
                  </button>
                </div>
                <input
                  id="income-split-contract-search"
                  type="search"
                  placeholder="Número de contrato o cliente…"
                  value={splitContractSearch}
                  onChange={(e) => setSplitContractSearch(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
              </div>
              <div className="rounded-xl border border-gray-200 bg-white p-3 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium text-gray-900">Distribución por unidad</p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      type="button"
                      className="!min-h-0"
                      onClick={applyEqualSplit}
                    >
                      Repartir monto igual
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      type="button"
                      className="!min-h-0"
                      onClick={addSplitLine}
                    >
                      Agregar unidad
                    </Button>
                  </div>
                </div>
                {splitLines.map((ln, idx) => (
                  <div
                    key={idx}
                    className="space-y-2 border-b border-gray-100 pb-3 last:border-0 last:pb-0"
                  >
                    <FormSelect
                      label={idx === 0 ? 'Contrato' : ''}
                      value={ln.contract_id}
                      onChange={(e) => updateSplitContract(idx, e.target.value)}
                      options={splitContractOptions}
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                      <div className="sm:col-span-4">
                        <FormSelect
                          label={idx === 0 ? 'Cuenta' : ''}
                          value={ln.payment_account_id}
                          onChange={(e) => updateSplitLine(idx, 'payment_account_id', e.target.value)}
                          options={incomeAccountDropdownOptions}
                        />
                      </div>
                      <div className="sm:col-span-4">
                        <FormSelect
                          label={idx === 0 ? 'Unidad' : ''}
                          value={ln.business_unit}
                          onChange={(e) => updateSplitLine(idx, 'business_unit', e.target.value)}
                          options={[{ value: '', label: '— Unidad —' }, ...BUSINESS_UNIT_OPTIONS]}
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <FormInput
                          label={idx === 0 ? 'Importe' : ''}
                          type="number"
                          step="0.01"
                          min="0"
                          value={ln.amount}
                          onChange={(e) => updateSplitLine(idx, 'amount', e.target.value)}
                          className="!mb-0"
                        />
                      </div>
                      <div className="sm:col-span-1 flex pb-6 sm:pb-0 justify-end sm:justify-center">
                        {splitLines.length > 2 && (
                          <button
                            type="button"
                            onClick={() => removeSplitLine(idx)}
                            className="text-sm text-red-600 hover:text-red-800 font-medium whitespace-nowrap"
                            title="Quitar línea"
                          >
                            Quitar
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
                <p
                  className={`text-sm tabular-nums ${
                    totalAmountCents <= 0
                      ? 'text-gray-500'
                      : Math.abs(splitDistributedCents - totalAmountCents) <= 1
                        ? 'text-emerald-700'
                        : 'text-red-600'
                  }`}
                >
                  Suma distribuida: {formatCurrency(splitDistributedCents / 100)} · Monto total:{' '}
                  {formatCurrency(totalAmountCents / 100)}
                  {totalAmountCents > 0 &&
                    Math.abs(splitDistributedCents - totalAmountCents) > 1 && (
                      <span>
                        {' '}
                        · Diferencia:{' '}
                        {formatCurrency((splitDistributedCents - totalAmountCents) / 100)}
                      </span>
                    )}
                </p>
              </div>
            </>
          ) : (
            <>
              <FormSelect
                label="Cuenta"
                value={formData.accountId}
                onChange={(e) => setFormData({ ...formData, accountId: e.target.value })}
                options={incomeAccountDropdownOptions}
              />
              <FormSelect
                label="Unidad de negocio (de quién es el dinero)"
                value={formData.businessUnit}
                onChange={(e) => setFormData({ ...formData, businessUnit: e.target.value })}
                options={[{ value: '', label: '— Seleccione unidad —' }, ...BUSINESS_UNIT_OPTIONS]}
              />
            </>
          )}

          <div className="grid grid-cols-2 gap-4">
            {/* Payment Date */}
            <FormInput
              label="Fecha de Pago"
              type="date"
              value={formData.paymentDate}
              onChange={(e) => setFormData({ ...formData, paymentDate: e.target.value })}
              required
            />

            {/* Invoice Number */}
            <FormInput
              label="Número de Factura (Opcional)"
              type="text"
              value={formData.invoiceNumber}
              onChange={(e) => setFormData({ ...formData, invoiceNumber: e.target.value })}
              placeholder="Ej: FAC-001"
            />
          </div>

          {/* Info Box */}
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
            <div className="flex items-start gap-2">
              <FileDown size={20} className="text-blue-600 mt-0.5" />
              <div className="text-sm text-blue-800">
                <p className="font-semibold mb-1">Generación Automática de Recibo</p>
                <p>Al guardar el pago, se generará y descargará automáticamente un recibo en PDF con toda la información del servicio y el pago.</p>
              </div>
            </div>
          </div>

          {/* Buttons */}
          <div className="flex justify-end gap-3 pt-4 border-t">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setIsModalOpen(false);
                setIncomeModalAccountSearch('');
                resetSplit();
              }}
            >
              Cancelar
            </Button>
            <Button type="submit" variant="success" disabled={!splitSumOk}>
              {editingPayment ? '💾 Actualizar y Generar Recibo' : '💾 Guardar y Generar Recibo'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={isTransferModalOpen}
        onClose={() => {
          setIsTransferModalOpen(false);
          setTransferModalAccountSearch('');
        }}
        title="Transferencia entre cuentas"
        size="md"
      >
        <form onSubmit={handleSubmitTransfer} className="space-y-4">
          <p className="text-sm text-gray-600">
            Registra un traspaso: se descuenta el monto de la cuenta origen y se abona en la
            destino. La misma unidad de negocio sale de una cuenta y entra a la otra. No cuenta
            como ingreso de operación (solo mueve saldo entre cuentas). También aparece un egreso
            en Egresos vinculado a la misma operación.
          </p>
          <div>
            <label
              htmlFor="transfer-modal-account-search"
              className="block text-sm font-medium text-gray-700 mb-1"
            >
              Buscar cuenta (filtra origen y destino)
            </label>
            <input
              id="transfer-modal-account-search"
              type="search"
              placeholder="Nombre, código, banco…"
              value={transferModalAccountSearch}
              onChange={(e) => setTransferModalAccountSearch(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            />
            {transferModalAccountSearch.trim() && transferAccountDropdownOptions.length === 0 && (
              <p className="mt-1 text-sm text-amber-600">
                No se encontraron cuentas con ese criterio.
              </p>
            )}
          </div>
          <FormSelect
            label="Cuenta origen (sale el dinero)"
            value={transferForm.fromAccountId}
            onChange={(e) =>
              setTransferForm({ ...transferForm, fromAccountId: e.target.value })
            }
            options={transferAccountDropdownOptions}
            required
          />
          <FormSelect
            label="Cuenta destino (entra el dinero)"
            value={transferForm.toAccountId}
            onChange={(e) =>
              setTransferForm({ ...transferForm, toAccountId: e.target.value })
            }
            options={transferAccountDropdownOptions}
            required
          />
          <FormSelect
            label="Unidad de negocio"
            value={transferForm.businessUnit}
            onChange={(e) =>
              setTransferForm({ ...transferForm, businessUnit: e.target.value })
            }
            options={[{ value: '', label: '— Seleccione unidad —' }, ...BUSINESS_UNIT_OPTIONS]}
            required
          />
          <div className="grid grid-cols-2 gap-4">
            <FormInput
              label="Monto"
              type="number"
              step="0.01"
              value={transferForm.amount}
              onChange={(e) =>
                setTransferForm({ ...transferForm, amount: e.target.value })
              }
              required
            />
            <FormInput
              label="Fecha"
              type="date"
              value={transferForm.transferDate}
              onChange={(e) =>
                setTransferForm({ ...transferForm, transferDate: e.target.value })
              }
              required
            />
          </div>
          <FormInput
            label="Nota (opcional)"
            value={transferForm.note}
            onChange={(e) =>
              setTransferForm({ ...transferForm, note: e.target.value })
            }
            placeholder="Ej. Préstamo entre cuentas BANAMEX"
          />
          <div className="flex justify-end gap-3 pt-4 border-t">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setIsTransferModalOpen(false);
                setTransferModalAccountSearch('');
              }}
            >
              Cancelar
            </Button>
            <Button type="submit" variant="primary">
              Registrar transferencia
            </Button>
          </div>
        </form>
      </Modal>

      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
};

export default Payments;
