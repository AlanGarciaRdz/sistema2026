const pool = require('../config/db');
const { normalizeBusinessUnit } = require('../utils/businessUnits');

function canonicalUnit(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.toUpperCase() === 'SIN ASIGNAR') return 'SIN ASIGNAR';
  return normalizeBusinessUnit(trimmed) || trimmed;
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Rango [desde, hasta] normalizado o null. */
const normalizeQueryRange = (a, b) => {
  if (a == null || b == null || a === '' || b === '') return null;
  let x = String(a).trim();
  let y = String(b).trim();
  if (!DATE_ONLY.test(x) || !DATE_ONLY.test(y)) return null;
  if (x > y) {
    const t = x;
    x = y;
    y = t;
  }
  return [x, y];
};

// Get dashboard metrics and data
const getDashboardData = async (req, res) => {
  try {
    const { start, end, metricStart, metricEnd } = req.query;
    const userRange = normalizeQueryRange(start, end);
    const metricFallback = !userRange && normalizeQueryRange(metricStart, metricEnd);
    const metricsRange = userRange || metricFallback;
    const hasUserAccountsRange = Boolean(userRange);

    // Get total clients
    const clientsResult = await pool.query('SELECT COUNT(*) as total FROM clients');

    /** Suma de total_amount de contratos en estado Por cobrar (instantáneo, no filtrado por fechas). */
    const porCobrarResult = await pool.query(
      `SELECT COALESCE(SUM(total_amount), 0)::numeric AS total
       FROM contracts WHERE status = 'Por cobrar'`
    );
    // Ingresos: mismo criterio que Payments.jsx (todos los tipos, incl. transferencias internas).
    // Rango: URL start/end, o metricStart/metricEnd (mes local del navegador), o mes en America/Mexico_City.
    const revenueQuery = metricsRange
      ? `SELECT COALESCE(SUM(amount), 0)::numeric AS total FROM payments
         WHERE payment_date::date >= $1::date AND payment_date::date <= $2::date
           AND payment_type IS DISTINCT FROM 'Ajuste de saldo'`
      : `WITH mx AS (
           SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'America/Mexico_City')::date AS today_mx
         )
         SELECT COALESCE(SUM(p.amount), 0)::numeric AS total
         FROM payments p, mx
         WHERE p.payment_date::date >= date_trunc('month', mx.today_mx)::date
           AND p.payment_date::date < (date_trunc('month', mx.today_mx) + interval '1 month')::date
           AND p.payment_type IS DISTINCT FROM 'Ajuste de saldo'`;
    const revenueResult = await pool.query(revenueQuery, metricsRange || []);
    const revenueTotal = parseFloat(revenueResult.rows[0].total) || 0;

    /** Viajes y valor contratado: mismos contratos (fecha de inicio en el rango). Ticket = suma montos ÷ viajes. */
    const tripsQuery = metricsRange
      ? `SELECT COUNT(*)::int AS total_trips,
                COALESCE(SUM(total_amount), 0)::numeric AS contracts_value_total
         FROM contracts
         WHERE start_date IS NOT NULL
           AND start_date::date >= $1::date AND start_date::date <= $2::date`
      : `WITH mx AS (
           SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'America/Mexico_City')::date AS today_mx
         )
         SELECT COUNT(*)::int AS total_trips,
                COALESCE(SUM(co.total_amount), 0)::numeric AS contracts_value_total
         FROM contracts co, mx
         WHERE co.start_date IS NOT NULL
           AND co.start_date::date >= date_trunc('month', mx.today_mx)::date
           AND co.start_date::date < (date_trunc('month', mx.today_mx) + interval '1 month')::date`;
    const tripsResult = await pool.query(tripsQuery, metricsRange || []);
    const totalTrips = parseInt(tripsResult.rows[0].total_trips, 10) || 0;
    const periodContractsValue = parseFloat(tripsResult.rows[0].contracts_value_total) || 0;
    const estimatedAvgTicket = totalTrips > 0 ? periodContractsValue / totalTrips : 0;

    /**
     * Margen bruto: por viaje (contrato con inicio en el período) = total_amount − egresos ligados al contrato.
     * Los egresos del viaje se suman aunque su fecha caiga fuera del período (atribuidos al contrato).
     */
    const grossMarginQuery = metricsRange
      ? `SELECT COALESCE(SUM(co.total_amount), 0)::numeric AS contracts_value,
                COALESCE(SUM(COALESCE(ce.contract_expenses, 0)), 0)::numeric AS contract_expenses,
                COALESCE(SUM(co.total_amount - COALESCE(ce.contract_expenses, 0)), 0)::numeric AS gross_margin
         FROM contracts co
         LEFT JOIN (
           SELECT contract_id, SUM(amount)::numeric AS contract_expenses
           FROM expenses
           WHERE contract_id IS NOT NULL
             AND expense_type IS DISTINCT FROM 'Transferencia entre cuentas'
           GROUP BY contract_id
         ) ce ON ce.contract_id = co.id
         WHERE co.start_date IS NOT NULL
           AND co.start_date::date >= $1::date AND co.start_date::date <= $2::date`
      : `WITH mx AS (
           SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'America/Mexico_City')::date AS today_mx
         )
         SELECT COALESCE(SUM(co.total_amount), 0)::numeric AS contracts_value,
                COALESCE(SUM(COALESCE(ce.contract_expenses, 0)), 0)::numeric AS contract_expenses,
                COALESCE(SUM(co.total_amount - COALESCE(ce.contract_expenses, 0)), 0)::numeric AS gross_margin
         FROM contracts co
         LEFT JOIN (
           SELECT contract_id, SUM(amount)::numeric AS contract_expenses
           FROM expenses
           WHERE contract_id IS NOT NULL
             AND expense_type IS DISTINCT FROM 'Transferencia entre cuentas'
           GROUP BY contract_id
         ) ce ON ce.contract_id = co.id, mx
         WHERE co.start_date IS NOT NULL
           AND co.start_date::date >= date_trunc('month', mx.today_mx)::date
           AND co.start_date::date < (date_trunc('month', mx.today_mx) + interval '1 month')::date`;
    const grossMarginResult = await pool.query(grossMarginQuery, metricsRange || []);
    const grossMargin = parseFloat(grossMarginResult.rows[0].gross_margin) || 0;
    const periodContractExpenses = parseFloat(grossMarginResult.rows[0].contract_expenses) || 0;

    /** Margen operativo (v1): egresos del período sin contrato asignado. */
    const operatingMarginQuery = metricsRange
      ? `SELECT COALESCE(SUM(amount), 0)::numeric AS total
         FROM expenses
         WHERE contract_id IS NULL
           AND expense_type IS DISTINCT FROM 'Transferencia entre cuentas'
           AND expense_type IS DISTINCT FROM 'Ajuste de saldo'
           AND expense_date::date >= $1::date AND expense_date::date <= $2::date`
      : `WITH mx AS (
           SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'America/Mexico_City')::date AS today_mx
         )
         SELECT COALESCE(SUM(e.amount), 0)::numeric AS total
         FROM expenses e, mx
         WHERE e.contract_id IS NULL
           AND e.expense_type IS DISTINCT FROM 'Transferencia entre cuentas'
           AND e.expense_type IS DISTINCT FROM 'Ajuste de saldo'
           AND e.expense_date::date >= date_trunc('month', mx.today_mx)::date
           AND e.expense_date::date < (date_trunc('month', mx.today_mx) + interval '1 month')::date`;
    const operatingMarginResult = await pool.query(operatingMarginQuery, metricsRange || []);
    const operatingMarginExpenses = parseFloat(operatingMarginResult.rows[0].total) || 0;

    // Egresos: misma base que Egresos.jsx.
    const expensesQuery = metricsRange
      ? `SELECT COALESCE(SUM(amount), 0) as total FROM expenses
         WHERE expense_date::date >= $1::date AND expense_date::date <= $2::date
           AND expense_type IS DISTINCT FROM 'Ajuste de saldo'`
      : `WITH mx AS (
           SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'America/Mexico_City')::date AS today_mx
         )
         SELECT COALESCE(SUM(e.amount), 0) AS total
         FROM expenses e, mx
         WHERE e.expense_date::date >= date_trunc('month', mx.today_mx)::date
           AND e.expense_date::date < (date_trunc('month', mx.today_mx) + interval '1 month')::date
           AND e.expense_type IS DISTINCT FROM 'Ajuste de saldo'`;
    const expensesResult = await pool.query(expensesQuery, metricsRange || []);

    /** Egresos por tipo de gasto (mismo período que ingresos/egresos; sin transferencias internas). */
    const expensesByTypeQuery = metricsRange
      ? `SELECT COALESCE(NULLIF(TRIM(expense_type), ''), 'Sin tipo') AS expense_type,
                COALESCE(SUM(amount), 0)::numeric AS total,
                COUNT(*)::int AS expense_count
         FROM expenses
         WHERE expense_type IS DISTINCT FROM 'Transferencia entre cuentas'
           AND expense_type IS DISTINCT FROM 'Ajuste de saldo'
           AND expense_date::date >= $1::date AND expense_date::date <= $2::date
         GROUP BY 1
         ORDER BY total DESC`
      : `WITH mx AS (
           SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'America/Mexico_City')::date AS today_mx
         )
         SELECT COALESCE(NULLIF(TRIM(e.expense_type), ''), 'Sin tipo') AS expense_type,
                COALESCE(SUM(e.amount), 0)::numeric AS total,
                COUNT(*)::int AS expense_count
         FROM expenses e, mx
         WHERE e.expense_type IS DISTINCT FROM 'Transferencia entre cuentas'
           AND e.expense_type IS DISTINCT FROM 'Ajuste de saldo'
           AND e.expense_date::date >= date_trunc('month', mx.today_mx)::date
           AND e.expense_date::date < (date_trunc('month', mx.today_mx) + interval '1 month')::date
         GROUP BY 1
         ORDER BY total DESC`;
    const expensesByTypeResult = await pool.query(expensesByTypeQuery, metricsRange || []);
    const expensesByType = expensesByTypeResult.rows.map((row) => ({
      expenseType: row.expense_type,
      total: parseFloat(row.total) || 0,
      count: parseInt(row.expense_count, 10) || 0
    }));

    // Cuentas: solo si el usuario eligió fechas en la URL (no aplica a metricStart/metricEnd).
    const accountsQuery = hasUserAccountsRange
      ? `SELECT pa.id, pa.account_name, pa.bank_name, pa.fund_kind,
           COALESCE(pa.business_unit, 'Sin unidad') as business_unit,
           COALESCE(p.total, 0)::numeric - COALESCE(e.total, 0)::numeric as balance
         FROM payment_accounts pa
         LEFT JOIN (
           SELECT payment_account_id, SUM(amount) as total FROM payments
           WHERE payment_date >= $1 AND payment_date <= $2 GROUP BY payment_account_id
         ) p ON pa.id = p.payment_account_id
         LEFT JOIN (
           SELECT payment_account_id, SUM(amount) as total FROM expenses
           WHERE expense_date >= $1 AND expense_date <= $2 GROUP BY payment_account_id
         ) e ON pa.id = e.payment_account_id
         WHERE (pa.status = 'Active' OR pa.status IS NULL)
           AND COALESCE(pa.is_cash_account, TRUE) = TRUE
         ORDER BY CASE WHEN COALESCE(pa.fund_kind, 'operativa') = 'inversion' THEN 1 ELSE 0 END, pa.account_name`
      : `SELECT pa.id, pa.account_name, pa.bank_name, pa.fund_kind,
           COALESCE(pa.business_unit, 'Sin unidad') as business_unit,
           COALESCE(p.total, 0)::numeric - COALESCE(e.total, 0)::numeric as balance
         FROM payment_accounts pa
         LEFT JOIN (
           SELECT payment_account_id, SUM(amount) as total FROM payments GROUP BY payment_account_id
         ) p ON pa.id = p.payment_account_id
         LEFT JOIN (
           SELECT payment_account_id, SUM(amount) as total FROM expenses GROUP BY payment_account_id
         ) e ON pa.id = e.payment_account_id
         WHERE (pa.status = 'Active' OR pa.status IS NULL)
           AND COALESCE(pa.is_cash_account, TRUE) = TRUE
         ORDER BY CASE WHEN COALESCE(pa.fund_kind, 'operativa') = 'inversion' THEN 1 ELSE 0 END, pa.account_name`;
    const accountsResult = await pool.query(accountsQuery, hasUserAccountsRange ? userRange : []);

    const unitBalancesQuery = hasUserAccountsRange
      ? `SELECT m.payment_account_id,
                COALESCE(NULLIF(TRIM(m.business_unit), ''), 'SIN ASIGNAR') AS business_unit,
                COALESCE(SUM(m.delta), 0)::numeric AS balance
         FROM (
           SELECT payment_account_id, business_unit, amount AS delta
           FROM payments
           WHERE payment_date >= $1 AND payment_date <= $2
           UNION ALL
           SELECT payment_account_id, business_unit, -amount AS delta
           FROM expenses
           WHERE expense_date >= $1 AND expense_date <= $2
         ) m
         GROUP BY 1, 2`
      : `SELECT m.payment_account_id,
                COALESCE(NULLIF(TRIM(m.business_unit), ''), 'SIN ASIGNAR') AS business_unit,
                COALESCE(SUM(m.delta), 0)::numeric AS balance
         FROM (
           SELECT payment_account_id, business_unit, amount AS delta FROM payments
           UNION ALL
           SELECT payment_account_id, business_unit, -amount AS delta FROM expenses
         ) m
         GROUP BY 1, 2`;
    const unitBalancesResult = await pool.query(
      unitBalancesQuery,
      hasUserAccountsRange ? userRange : []
    );
    const unitBalancesByAccount = new Map();
    for (const row of unitBalancesResult.rows) {
      const accountId = Number(row.payment_account_id);
      if (!unitBalancesByAccount.has(accountId)) unitBalancesByAccount.set(accountId, new Map());
      const unitMap = unitBalancesByAccount.get(accountId);
      const unit = canonicalUnit(row.business_unit);
      unitMap.set(unit, (unitMap.get(unit) || 0) + (parseFloat(row.balance) || 0));
    }
    
    // Get 5 most recent contracts
    const recentContractsResult = await pool.query(`
      SELECT co.id, co.contract_number, co.start_date, co.end_date,
             co.total_amount, co.status, c.name as client_name
      FROM contracts co
      LEFT JOIN clients c ON co.client_id = c.id
      ORDER BY co.created_at DESC
      LIMIT 5
    `);
    
    // Get 5 upcoming assignments
    const upcomingAssignmentsResult = await pool.query(`
      SELECT a.id, a.driving_date, co.contract_number,
             d.name as driver_name, v.vehicle_code, c.name as client_name
      FROM assignments a
      LEFT JOIN contracts co ON a.contract_id = co.id
      LEFT JOIN clients c ON co.client_id = c.id
      LEFT JOIN drivers d ON a.driver_id = d.id
      LEFT JOIN vehicles v ON a.vehicle_id = v.id
      WHERE a.driving_date >= CURRENT_DATE
      ORDER BY a.driving_date ASC
      LIMIT 5
    `);
    
    const cashAccounts = accountsResult.rows.map((row) => ({
      id: row.id,
      account_name: row.account_name,
      bank_name: row.bank_name,
      fund_kind: row.fund_kind || 'operativa',
      balance: parseFloat(row.balance) || 0,
      unitBalances: [...(unitBalancesByAccount.get(Number(row.id)) || new Map()).entries()]
        .map(([businessUnit, balance]) => ({ businessUnit, balance: Math.round(balance * 100) / 100 }))
        .filter((unit) => Math.abs(unit.balance) >= 0.005)
        .sort((a, b) => b.balance - a.balance || a.businessUnit.localeCompare(b.businessUnit, 'es'))
    }));

    const flowRange = metricsRange;
    const incomeByUnitSql = flowRange
      ? `SELECT COALESCE(NULLIF(TRIM(business_unit), ''), 'Sin unidad') AS business_unit,
                COALESCE(SUM(amount), 0)::numeric AS income
         FROM payments
         WHERE payment_date >= $1 AND payment_date <= $2
           AND payment_type IS DISTINCT FROM 'Transferencia interna'
           AND payment_type IS DISTINCT FROM 'Ajuste de saldo'
         GROUP BY 1`
      : `SELECT COALESCE(NULLIF(TRIM(business_unit), ''), 'Sin unidad') AS business_unit,
                COALESCE(SUM(amount), 0)::numeric AS income
         FROM payments
         WHERE payment_type IS DISTINCT FROM 'Transferencia interna'
           AND payment_type IS DISTINCT FROM 'Ajuste de saldo'
         GROUP BY 1`;
    const expensesByUnitSql = flowRange
      ? `SELECT COALESCE(NULLIF(TRIM(business_unit), ''), 'Sin unidad') AS business_unit,
                COALESCE(SUM(amount), 0)::numeric AS expenses
         FROM expenses
         WHERE expense_date >= $1 AND expense_date <= $2
           AND expense_type IS DISTINCT FROM 'Transferencia entre cuentas'
           AND expense_type IS DISTINCT FROM 'Ajuste de saldo'
         GROUP BY 1`
      : `SELECT COALESCE(NULLIF(TRIM(business_unit), ''), 'Sin unidad') AS business_unit,
                COALESCE(SUM(amount), 0)::numeric AS expenses
         FROM expenses
         WHERE expense_type IS DISTINCT FROM 'Transferencia entre cuentas'
           AND expense_type IS DISTINCT FROM 'Ajuste de saldo'
         GROUP BY 1`;
    const [incomeByUnitRes, expensesByUnitRes] = await Promise.all([
      pool.query(incomeByUnitSql, flowRange || []),
      pool.query(expensesByUnitSql, flowRange || [])
    ]);
    const flowMap = new Map();
    for (const row of incomeByUnitRes.rows) {
      const key = row.business_unit || 'Sin unidad';
      flowMap.set(key, { businessUnit: key, income: parseFloat(row.income) || 0, expenses: 0 });
    }
    for (const row of expensesByUnitRes.rows) {
      const key = row.business_unit || 'Sin unidad';
      const cur = flowMap.get(key) || { businessUnit: key, income: 0, expenses: 0 };
      cur.expenses = parseFloat(row.expenses) || 0;
      flowMap.set(key, cur);
    }
    const flowByUnit = [...flowMap.values()]
      .map((u) => ({ ...u, net: u.income - u.expenses }))
      .sort((a, b) => b.income - a.income || a.businessUnit.localeCompare(b.businessUnit, 'es'));

    // Compat: un solo grupo de caja (la unidad ya no vive en la cuenta).
    const accountsByBusinessUnit = [
      {
        businessUnit: 'Caja',
        accounts: cashAccounts,
        totalBalance: cashAccounts.reduce((s, a) => s + a.balance, 0)
      }
    ];

    const accountsByBankMap = {};
    for (const row of accountsResult.rows) {
      const raw = row.bank_name != null ? String(row.bank_name).trim() : '';
      const bank = raw || 'Sin banco';
      if (!accountsByBankMap[bank]) {
        accountsByBankMap[bank] = { bankName: bank, totalBalance: 0, accountCount: 0 };
      }
      const balance = parseFloat(row.balance) || 0;
      accountsByBankMap[bank].totalBalance += balance;
      accountsByBankMap[bank].accountCount += 1;
    }
    const accountsByBank = Object.values(accountsByBankMap).sort(
      (a, b) => b.totalBalance - a.totalBalance || a.bankName.localeCompare(b.bankName, 'es')
    );

    const dashboardData = {
      metrics: {
        totalClients: parseInt(clientsResult.rows[0].total),
        totalDueToCollect: parseFloat(porCobrarResult.rows[0].total),
        currentMonthRevenue: revenueTotal,
        currentMonthExpenses: parseFloat(expensesResult.rows[0].total),
        totalTrips,
        periodContractsValue,
        periodContractExpenses,
        grossMargin,
        operatingMarginExpenses,
        estimatedAvgTicket,
        dateRange: userRange ? { start: userRange[0], end: userRange[1] } : null
      },
      accountsByBank,
      accountsByBusinessUnit,
      cashAccounts,
      flowByUnit,
      expensesByType,
      recentContracts: recentContractsResult.rows,
      upcomingAssignments: upcomingAssignmentsResult.rows
    };
    
    res.json({ success: true, data: dashboardData });
  } catch (error) {
    console.error('Error fetching dashboard data:', error);
    res.status(500).json({ success: false, error: error.message });
  }
};

module.exports = {
  getDashboardData
};
