const pool = require('../config/db');
const { ensureCashAccounts } = require('./ensureCashAccounts');
const { resolveUnitForContractId } = require('./resolveBusinessUnit');
const { BUSINESS_UNITS, normalizeBusinessUnit } = require('./businessUnits');
const { createAccountTransferRecord } = require('./accountTransfers');

function money(n) {
  const value = Number(n || 0);
  const formatted = Math.abs(value).toLocaleString('es-MX', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  return `${value < 0 ? '-' : ''}$${formatted}`;
}

function roundMoney(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function mdSafe(text) {
  return String(text || '').replace(/[*_`\[]/g, '');
}

function unitLabel(value) {
  return BUSINESS_UNITS.find((unit) => unit.value === value)?.label || value;
}

function canonicalUnit(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.toUpperCase() === 'SIN ASIGNAR') return 'SIN ASIGNAR';
  return normalizeBusinessUnit(trimmed) || trimmed;
}

function splitTelegramMessages(blocks, limit = 3900) {
  const messages = [];
  let current = '';
  for (const block of blocks) {
    const next = current ? `${current}\n\n${block}` : block;
    if (current && next.length > limit) {
      messages.push(current);
      current = block;
    } else {
      current = next;
    }
  }
  if (current) messages.push(current);
  return messages;
}

function todayYmd() {
  const d = new Date();
  const pad = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function paymentMethodForAccount(account) {
  const type = String(account?.account_type || '').toLowerCase();
  const code = String(account?.account_code || '').toUpperCase();
  if (code === 'CASH' || type.includes('efectivo')) return 'Efectivo';
  if (code === 'CLARA' || type.includes('tarjeta')) return 'Tarjeta';
  return 'Transferencia';
}

async function listCashAccounts() {
  await ensureCashAccounts();
  const result = await pool.query(
    `SELECT id, account_code, account_name, account_type, bank_name, fund_kind
     FROM payment_accounts
     WHERE COALESCE(is_cash_account, TRUE) = TRUE
       AND (status IS NULL OR status ILIKE 'active')
     ORDER BY CASE WHEN COALESCE(fund_kind, 'operativa') = 'inversion' THEN 1 ELSE 0 END, account_name`
  );
  return result.rows;
}

async function findContractByFolio(raw) {
  const folio = String(raw || '').trim();
  if (!folio) return null;
  const result = await pool.query(
    `SELECT id, contract_number, vehicle_name
     FROM contracts
     WHERE TRIM(contract_number) = $1
     LIMIT 1`,
    [folio]
  );
  return result.rows[0] || null;
}

async function saveCashMovement(draft) {
  await ensureCashAccounts();
  const amount = parseFloat(draft.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Monto inválido');
  }
  const accountId = parseInt(draft.account_id, 10);
  if (!Number.isFinite(accountId)) {
    throw new Error('Falta la cuenta');
  }
  const acc = await pool.query(
    `SELECT id, account_name, account_type, account_code
     FROM payment_accounts
     WHERE id = $1 AND COALESCE(is_cash_account, TRUE) = TRUE`,
    [accountId]
  );
  if (!acc.rows[0]) throw new Error('Cuenta no encontrada');

  let contract = null;
  if (draft.contract_id) {
    const c = await pool.query(
      'SELECT id, contract_number FROM contracts WHERE id = $1',
      [draft.contract_id]
    );
    contract = c.rows[0] || null;
  } else if (draft.contract_number) {
    contract = await findContractByFolio(draft.contract_number);
  }

  let unit = draft.business_unit || null;
  if (!unit && contract?.id) {
    unit = await resolveUnitForContractId(contract.id);
  }

  const date = draft.date || todayYmd();
  const notes = draft.notes
    ? JSON.stringify({ source: 'telegram_bot', user_notes: String(draft.notes).trim() })
    : JSON.stringify({ source: 'telegram_bot' });

  if (draft.kind === 'egreso') {
    const result = await pool.query(
      `INSERT INTO expenses (
        contract_id, expense_type, amount, payment_account_id,
        business_unit, expense_date, notes, validation_status
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'approved')
      RETURNING *`,
      [
        contract?.id || null,
        draft.expense_type || 'Otro',
        amount,
        accountId,
        unit,
        date,
        notes
      ]
    );
    return {
      kind: 'egreso',
      row: result.rows[0],
      account: acc.rows[0],
      contract,
      unit
    };
  }

  const result = await pool.query(
    `INSERT INTO payments (
      contract_id, contract_number, payment_type, amount, payment_method,
      payment_account_id, payment_date, notes, business_unit
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
    RETURNING *`,
    [
      contract?.id || null,
      contract?.contract_number || null,
      draft.payment_type || (contract ? 'Parcial' : 'Otro ingreso'),
      amount,
      paymentMethodForAccount(acc.rows[0]),
      accountId,
      date,
      notes,
      unit
    ]
  );
  return {
    kind: 'ingreso',
    row: result.rows[0],
    account: acc.rows[0],
    contract,
    unit
  };
}

async function saveCashTransfer(draft) {
  const saved = await createAccountTransferRecord({
    fromAccountId: draft.from_account_id,
    toAccountId: draft.to_account_id,
    amount: draft.amount,
    transferDate: draft.date,
    note: draft.notes,
    businessUnit: draft.business_unit
  });
  return saved;
}

function formatTransferSaved(saved) {
  return [
    '✅ Transferencia registrada',
    `Monto: *${money(saved.amount)}*`,
    `De: *${saved.from.account_name}*`,
    `A: *${saved.to.account_name}*`,
    `Unidad: *${unitLabel(saved.business_unit)}*`,
    `Fecha: ${String(saved.transfer_date).slice(0, 10)}`
  ].join('\n');
}

function formatCashSaved(saved) {
  const title = saved.kind === 'egreso' ? '✅ Egreso registrado' : '✅ Ingreso registrado';
  const lines = [
    title,
    `Monto: *${money(saved.row.amount)}*`,
    `Cuenta: *${saved.account.account_name}*`,
    `Unidad: *${saved.unit || 'Sin unidad'}*`
  ];
  if (saved.kind === 'egreso') {
    lines.push(`Tipo: ${saved.row.expense_type || '—'}`);
  } else {
    lines.push(`Tipo: ${saved.row.payment_type || '—'}`);
  }
  if (saved.contract?.contract_number) {
    lines.push(`Contrato: ${saved.contract.contract_number}`);
  }
  lines.push(`Fecha: ${String(saved.row.payment_date || saved.row.expense_date).slice(0, 10)}`);
  return lines.join('\n');
}

async function loadCashSnapshot() {
  await ensureCashAccounts();
  const accountsResult = await pool.query(
    `SELECT pa.id, pa.account_name, pa.bank_name, pa.fund_kind,
            COALESCE(p.total, 0)::numeric - COALESCE(e.total, 0)::numeric AS balance
     FROM payment_accounts pa
     LEFT JOIN (
       SELECT payment_account_id, SUM(amount) AS total FROM payments GROUP BY payment_account_id
     ) p ON pa.id = p.payment_account_id
     LEFT JOIN (
       SELECT payment_account_id, SUM(amount) AS total FROM expenses GROUP BY payment_account_id
     ) e ON pa.id = e.payment_account_id
     WHERE COALESCE(pa.is_cash_account, TRUE) = TRUE
       AND (pa.status IS NULL OR pa.status ILIKE 'active')
     ORDER BY CASE WHEN COALESCE(pa.fund_kind, 'operativa') = 'inversion' THEN 1 ELSE 0 END, pa.account_name`
  );
  const unitResult = await pool.query(
    `SELECT m.payment_account_id,
            COALESCE(NULLIF(TRIM(m.business_unit), ''), 'SIN ASIGNAR') AS business_unit,
            COALESCE(SUM(m.delta), 0)::numeric AS balance
     FROM (
       SELECT payment_account_id, business_unit, amount AS delta FROM payments
       UNION ALL
       SELECT payment_account_id, business_unit, -amount AS delta FROM expenses
     ) m
     GROUP BY 1, 2`
  );

  const unitMaps = new Map();
  for (const row of unitResult.rows) {
    const accountId = Number(row.payment_account_id);
    if (!unitMaps.has(accountId)) unitMaps.set(accountId, new Map());
    const unitMap = unitMaps.get(accountId);
    const unit = canonicalUnit(row.business_unit);
    unitMap.set(unit, roundMoney((unitMap.get(unit) || 0) + (parseFloat(row.balance) || 0)));
  }

  const accounts = accountsResult.rows.map((row) => {
    const unitBalances = [...(unitMaps.get(Number(row.id)) || new Map()).entries()]
      .map(([businessUnit, balance]) => ({ businessUnit, balance: roundMoney(balance) }))
      .filter((unit) => Math.abs(unit.balance) >= 0.005)
      .sort((a, b) => b.balance - a.balance || a.businessUnit.localeCompare(b.businessUnit, 'es'));
    return {
      id: row.id,
      account_name: row.account_name,
      bank_name: row.bank_name,
      fund_kind: row.fund_kind,
      balance: roundMoney(row.balance),
      unitBalances
    };
  });

  const groupsMap = new Map();
  for (const acc of accounts) {
    const bank = String(acc.bank_name || '').trim() || 'Sin banco';
    if (!groupsMap.has(bank)) groupsMap.set(bank, { bankName: bank, totalBalance: 0, accountCount: 0 });
    const group = groupsMap.get(bank);
    group.totalBalance = roundMoney(group.totalBalance + acc.balance);
    group.accountCount += 1;
  }
  const groups = [...groupsMap.values()].sort(
    (a, b) => b.totalBalance - a.totalBalance || a.bankName.localeCompare(b.bankName, 'es')
  );

  const unitsMap = new Map();
  for (const acc of accounts) {
    for (const unit of acc.unitBalances) {
      if (!unitsMap.has(unit.businessUnit)) {
        unitsMap.set(unit.businessUnit, { businessUnit: unit.businessUnit, total: 0, accounts: [] });
      }
      const entry = unitsMap.get(unit.businessUnit);
      entry.total = roundMoney(entry.total + unit.balance);
      entry.accounts.push({
        accountName: acc.account_name,
        fundKind: acc.fund_kind,
        balance: unit.balance
      });
    }
  }
  const units = [...unitsMap.values()]
    .map((entry) => ({
      ...entry,
      accounts: entry.accounts.sort(
        (a, b) => b.balance - a.balance || a.accountName.localeCompare(b.accountName, 'es')
      )
    }))
    .sort((a, b) => b.total - a.total || a.businessUnit.localeCompare(b.businessUnit, 'es'));

  const total = roundMoney(accounts.reduce((sum, acc) => sum + acc.balance, 0));
  return { accounts, groups, units, total };
}

async function todayCashFlow() {
  const today = todayYmd();
  const [inToday, outToday] = await Promise.all([
    pool.query(
      `SELECT COALESCE(SUM(amount), 0)::numeric AS total FROM payments
       WHERE payment_date = $1
         AND payment_type IS DISTINCT FROM 'Transferencia interna'
         AND payment_type IS DISTINCT FROM 'Ajuste de saldo'`,
      [today]
    ),
    pool.query(
      `SELECT COALESCE(SUM(amount), 0)::numeric AS total FROM expenses
       WHERE expense_date = $1
         AND expense_type IS DISTINCT FROM 'Transferencia entre cuentas'
         AND expense_type IS DISTINCT FROM 'Ajuste de saldo'`,
      [today]
    )
  ]);
  return {
    income: parseFloat(inToday.rows[0].total) || 0,
    expenses: parseFloat(outToday.rows[0].total) || 0
  };
}

function formatBankGroupsMessage(snapshot) {
  const lines = ['🏦 *Saldo por grupo*', ''];
  for (const group of snapshot.groups) {
    lines.push(`${mdSafe(group.bankName)}: *${money(group.totalBalance)}*`);
  }
  lines.push('', `Total: *${money(snapshot.total)}*`);
  return lines.join('\n');
}

function formatCashAccountsMessages(snapshot, flow) {
  const blocks = ['💼 *Saldos de caja*'];
  for (const acc of snapshot.accounts) {
    const kind = String(acc.fund_kind || '').toLowerCase() === 'inversion' ? ' · inversión' : '';
    const lines = [`*${mdSafe(acc.account_name)}*${kind}: *${money(acc.balance)}*`];
    for (const unit of acc.unitBalances) {
      lines.push(`  ${mdSafe(unitLabel(unit.businessUnit))}: ${money(unit.balance)}`);
    }
    blocks.push(lines.join('\n'));
  }
  const footer = [
    `Total: *${money(snapshot.total)}*`,
    `Hoy: ingresos ${money(flow.income)} · egresos ${money(flow.expenses)}`,
    '',
    'Por unidad: /unidad starex',
    'Registrar: /ingreso  /egreso'
  ].join('\n');
  blocks.push(footer);
  return splitTelegramMessages(blocks);
}

function formatUnitTotalsMessage(snapshot) {
  const lines = ['📊 *Saldo por unidad*', ''];
  for (const unit of snapshot.units) {
    lines.push(`${mdSafe(unitLabel(unit.businessUnit))}: *${money(unit.total)}*`);
  }
  lines.push('', 'Detalle: /unidad starex');
  return lines.join('\n');
}

function formatUnitDetailMessage(unitEntry) {
  const lines = [
    `🚌 *${mdSafe(unitLabel(unitEntry.businessUnit))}*`,
    `Total: *${money(unitEntry.total)}*`,
    '',
    'Dividido en:'
  ];
  for (const acc of unitEntry.accounts) {
    const kind = String(acc.fundKind || '').toLowerCase() === 'inversion' ? ' · inversión' : '';
    lines.push(`• ${mdSafe(acc.accountName)}${kind}: *${money(acc.balance)}*`);
  }
  return lines.join('\n');
}

function matchBusinessUnitQuery(raw) {
  const s = String(raw || '')
    .trim()
    .replace(/^\//, '')
    .replace(/^(unidad(?:es)?|saldo)\s+/i, '')
    .trim();
  if (!s) return { kind: 'all' };

  const compact = s
    .toUpperCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[\s-]+/g, '');
  if (compact.includes('CRAFTER')) {
    if (compact.includes('2025') || compact.endsWith('25') || compact.includes('CRAFTER25')) {
      return { kind: 'unit', unit: 'CRAFTER 2025' };
    }
    if (compact.includes('2024') || compact.endsWith('24') || compact.includes('CRAFTER24')) {
      return { kind: 'unit', unit: 'CRAFTER 2024' };
    }
    return { kind: 'ambiguous', options: ['CRAFTER 2024', 'CRAFTER 2025'] };
  }

  const normalized = canonicalUnit(s);
  if (BUSINESS_UNITS.some((unit) => unit.value === normalized)) {
    return { kind: 'unit', unit: normalized };
  }

  const hits = BUSINESS_UNITS.filter((unit) => {
    const label = unit.label
      .toUpperCase()
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .replace(/[\s-]+/g, '');
    const value = unit.value.toUpperCase().replace(/[\s-]+/g, '');
    return label.includes(compact) || value.includes(compact) || compact.includes(label);
  });
  if (hits.length === 1) return { kind: 'unit', unit: hits[0].value };
  if (hits.length > 1) return { kind: 'ambiguous', options: hits.map((unit) => unit.value) };
  return { kind: 'unknown', query: s };
}

function parseCashQuery(text) {
  const raw = String(text || '').trim();
  const lower = raw.toLowerCase();
  if (!raw) return null;
  if (
    lower === '/grupos' ||
    lower === 'grupos' ||
    lower === '/bancos' ||
    lower === 'bancos' ||
    lower === 'saldo por grupo' ||
    lower === '/grupo' ||
    lower === 'grupo'
  ) {
    return { type: 'groups' };
  }
  if (
    lower === '/caja' ||
    lower === 'caja' ||
    lower === '/saldos' ||
    lower === 'saldos'
  ) {
    return { type: 'caja' };
  }
  if (
    lower === '/unidad' ||
    lower === 'unidad' ||
    lower === '/unidades' ||
    lower === 'unidades'
  ) {
    return { type: 'units' };
  }
  if (/^\/?unidad(?:es)?\b/i.test(raw) || /^\/?saldo\s+\S+/i.test(raw)) {
    return { type: 'unit', match: matchBusinessUnitQuery(raw) };
  }
  const bare = matchBusinessUnitQuery(raw);
  if (bare.kind === 'unit' || bare.kind === 'ambiguous') {
    return { type: 'unit', match: bare };
  }
  return null;
}

async function formatCashBalances() {
  const snapshot = await loadCashSnapshot();
  const flow = await todayCashFlow();
  return [
    formatBankGroupsMessage(snapshot),
    ...formatCashAccountsMessages(snapshot, flow),
    formatUnitTotalsMessage(snapshot)
  ];
}

async function formatBankGroups() {
  const snapshot = await loadCashSnapshot();
  return [formatBankGroupsMessage(snapshot)];
}

async function formatUnitBalances(match) {
  if (!match || match.kind === 'all') {
    const snapshot = await loadCashSnapshot();
    return [formatUnitTotalsMessage(snapshot)];
  }
  if (match.kind === 'ambiguous') {
    const labels = match.options.map((unit) => unitLabel(unit)).join(' o ');
    return [`Hay más de una unidad. Prueba: /unidad ${labels}`];
  }
  if (match.kind === 'unknown') {
    return [`No reconocí la unidad *${mdSafe(match.query)}*. Prueba /unidad starex o /unidad.`];
  }
  const snapshot = await loadCashSnapshot();
  const entry = snapshot.units.find((unit) => unit.businessUnit === match.unit);
  if (!entry) {
    return [`${unitLabel(match.unit)}: *${money(0)}*\nNo hay saldo en las cuentas de caja.`];
  }
  return [formatUnitDetailMessage(entry)];
}

module.exports = {
  listCashAccounts,
  findContractByFolio,
  saveCashMovement,
  saveCashTransfer,
  formatCashSaved,
  formatTransferSaved,
  formatCashBalances,
  formatBankGroups,
  formatUnitBalances,
  parseCashQuery
};
