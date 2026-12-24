const { parseMoney } = require('./botContractParse');
const { getSession, setSession, clearSession } = require('./botSessions');
const { BUSINESS_UNITS, normalizeBusinessUnit } = require('./businessUnits');
const { listCashAccounts, findContractByFolio, formatCashBalances } = require('./botCashApi');

const EXPENSE_TYPES = [
  'Combustible',
  'Casetas',
  'Viatico',
  'Mantenimiento',
  'IMSS',
  'Nómina',
  'Otro'
];

const ACCOUNT_ALIASES = [
  { code: 'BBVA-INV', keys: ['bbva empresarial inversion', 'bbva empresarial inversión', 'bbva inversion', 'bbva inversión'] },
  { code: 'HEY-INV', keys: ['hey banco inversion', 'hey banco inversión', 'hey inversion', 'hey inversión'] },
  { code: 'BANORTE-INV', keys: ['banorte inversion', 'banorte inversión'] },
  { code: 'BBVA ALAN', keys: ['alan', 'bbva alan'] },
  { code: 'BBVA CARREON', keys: ['carreon', 'carreón', 'bbva carreon'] },
  { code: 'BBVA', keys: ['bbva empresarial', 'bbva', 'empresarial'] },
  { code: 'BANORTE', keys: ['banorte sprinter', 'sprinter banorte', 'banorte roja', 'banorte', 'roja'] },
  { code: 'BANAMEX', keys: ['banamex'] },
  { code: 'CASH', keys: ['efectivo', 'cash'] },
  { code: 'CLARA', keys: ['clara'] },
  { code: 'HEY', keys: ['hey banco', 'hey'] }
];

function money(n) {
  return `$${Number(n || 0).toLocaleString('es-MX', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  })}`;
}

function chunkButtons(buttons, perRow = 2) {
  const rows = [];
  for (let i = 0; i < buttons.length; i += perRow) {
    rows.push(buttons.slice(i, i + perRow));
  }
  return rows;
}

function cancelRow() {
  return [{ text: '❌ Cancelar', callback_data: 'cash_cancel' }];
}

function kindKeyboard() {
  return {
    inline_keyboard: [
      [
        { text: '💵 Ingreso', callback_data: 'cash_kind_in' },
        { text: '🧾 Egreso', callback_data: 'cash_kind_out' }
      ],
      [{ text: '🔁 Transferencia', callback_data: 'cash_kind_transfer' }],
      cancelRow()
    ]
  };
}

function accountKeyboard(accounts, excludeId) {
  const buttons = accounts
    .filter((a) => !excludeId || Number(a.id) !== Number(excludeId))
    .map((a) => ({
      text: String(a.account_name).slice(0, 32),
      callback_data: `cash_acc_${a.id}`
    }));
  const rows = chunkButtons(buttons, 2);
  rows.push(cancelRow());
  return { inline_keyboard: rows };
}

function unitKeyboard(required) {
  const buttons = BUSINESS_UNITS.map((u) => ({
    text: u.label,
    callback_data: `cash_unit_${u.value}`
  }));
  const rows = chunkButtons(buttons, 2);
  if (!required) rows.push([{ text: 'Sin unidad', callback_data: 'cash_unit_NONE' }]);
  rows.push(cancelRow());
  return { inline_keyboard: rows };
}

function expenseTypeKeyboard() {
  const buttons = EXPENSE_TYPES.map((t) => ({
    text: t,
    callback_data: `cash_type_${t}`
  }));
  const rows = chunkButtons(buttons, 2);
  rows.push(cancelRow());
  return { inline_keyboard: rows };
}

function skipNotesKeyboard() {
  return {
    inline_keyboard: [
      [{ text: 'Saltar nota', callback_data: 'cash_skip_notes' }],
      cancelRow()
    ]
  };
}

function skipContractKeyboard() {
  return {
    inline_keyboard: [
      [{ text: 'Sin contrato', callback_data: 'cash_skip_contract' }],
      cancelRow()
    ]
  };
}

function confirmKeyboard() {
  return {
    inline_keyboard: [
      [
        { text: '✅ Guardar', callback_data: 'cash_confirm_yes' },
        { text: '❌ Cancelar', callback_data: 'cash_cancel' }
      ]
    ]
  };
}

function emptyDraft(kind) {
  return {
    kind: kind || null,
    amount: null,
    account_id: null,
    account_name: null,
    from_account_id: null,
    from_account_name: null,
    to_account_id: null,
    to_account_name: null,
    business_unit: null,
    expense_type: null,
    contract_id: null,
    contract_number: null,
    notes: null
  };
}

function summary(draft) {
  if (draft.kind === 'transferencia') {
    const lines = [
      '🔁 *Transferencia*',
      `Monto: *${money(draft.amount)}*`,
      `De: *${draft.from_account_name || '—'}*`,
      `A: *${draft.to_account_name || '—'}*`,
      `Unidad: *${draft.business_unit || '—'}*`
    ];
    if (draft.notes) lines.push(`Nota: ${draft.notes}`);
    return lines.join('\n');
  }
  const lines = [
    draft.kind === 'egreso' ? '🧾 *Egreso*' : '💵 *Ingreso*',
    `Monto: *${money(draft.amount)}*`,
    `Cuenta: *${draft.account_name || '—'}*`,
    `Unidad: *${draft.business_unit || 'Sin unidad'}*`
  ];
  if (draft.kind === 'egreso') lines.push(`Tipo: *${draft.expense_type || '—'}*`);
  if (draft.contract_number) lines.push(`Contrato: *${draft.contract_number}*`);
  if (draft.notes) lines.push(`Nota: ${draft.notes}`);
  return lines.join('\n');
}

async function startCashWizard(chatId, kind) {
  const accounts = await listCashAccounts();
  setSession(chatId, {
    type: 'cash',
    step: kind ? 'amount' : 'kind',
    draft: emptyDraft(kind),
    accounts
  });
  if (!kind) {
    return {
      reply: '💼 *Caja*\n\n¿Qué quieres registrar?',
      replyMarkup: kindKeyboard()
    };
  }
  if (kind === 'transferencia') {
    return {
      reply: '🔁 *Transferencia*\n\nEscribe el *monto*.\nEjemplo: `1500`\n\n_O un renglón rápido:_\n`/transferencia 1500 de hey a bbva starex`'
    };
  }
  const label = kind === 'egreso' ? 'egreso' : 'ingreso';
  return {
    reply: `💼 *${label === 'egreso' ? 'Egreso' : 'Ingreso'}*\n\nEscribe el *monto*.\nEjemplo: \`1500\`\n\n_O un renglón rápido:_\n\`/${label} 1500 bbva transit\``
  };
}

async function startTransferWizard(chatId) {
  return startCashWizard(chatId, 'transferencia');
}

async function startCashBalance() {
  return { replies: await formatCashBalances() };
}

function findAccountByAlias(accounts, text) {
  const raw = String(text || '').toLowerCase();
  for (const alias of ACCOUNT_ALIASES) {
    if (alias.keys.some((k) => raw.includes(k))) {
      return accounts.find((a) => String(a.account_code).toUpperCase() === alias.code) || null;
    }
  }
  return null;
}

function knownUnit(raw) {
  const n = normalizeBusinessUnit(raw);
  if (!n) return null;
  const hit = BUSINESS_UNITS.find(
    (u) => u.value === n || u.label.toLowerCase() === String(n).toLowerCase()
  );
  return hit ? hit.value : null;
}

function findUnitInText(text) {
  const raw = String(text || '');
  const tokens = raw.split(/[\s,;/]+/).filter(Boolean);
  for (let i = 0; i < tokens.length; i += 1) {
    const pair = `${tokens[i]} ${tokens[i + 1] || ''}`.trim();
    const unit = knownUnit(pair) || knownUnit(tokens[i]);
    if (unit) return unit;
  }
  return knownUnit(raw);
}

async function tryQuickCash(chatId, text) {
  const raw = String(text || '').trim();
  const m = raw.match(/^\/?(ingreso|egreso)\s+(.+)$/i);
  if (!m) return null;
  const kind = m[1].toLowerCase() === 'egreso' ? 'egreso' : 'ingreso';
  const rest = m[2].trim();
  const amountMatch = rest.match(/(\d+(?:[.,]\d{1,2})?)/);
  const amount = amountMatch ? parseMoney(amountMatch[1]) : null;
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const accounts = await listCashAccounts();
  const account = findAccountByAlias(accounts, rest);
  const unitGuess = findUnitInText(rest.replace(amountMatch[0], ' '));
  if (!account || !unitGuess) return null;

  let expenseType = null;
  if (kind === 'egreso') {
    const lower = rest.toLowerCase();
    expenseType = EXPENSE_TYPES.find((t) => lower.includes(t.toLowerCase())) || 'Otro';
  }

  const draft = {
    ...emptyDraft(kind),
    amount,
    account_id: account.id,
    account_name: account.account_name,
    business_unit: unitGuess,
    expense_type: expenseType,
    notes: rest
  };

  const session = {
    type: 'cash',
    step: 'confirm',
    draft,
    accounts
  };
  setSession(chatId, session);
  if (kind === 'ingreso') {
    return afterUnit(chatId, session);
  }
  return askContract(chatId, session);
}

function findAccountsInText(accounts, text) {
  const raw = String(text || '').toLowerCase();
  const found = [];
  const used = new Set();
  const ranked = [];
  for (const alias of ACCOUNT_ALIASES) {
    const key = alias.keys.find((k) => raw.includes(k));
    if (!key) continue;
    ranked.push({ alias, index: raw.indexOf(key), keyLength: key.length });
  }
  ranked.sort((a, b) => a.index - b.index || b.keyLength - a.keyLength);
  for (const item of ranked) {
    const account = accounts.find((a) => String(a.account_code).toUpperCase() === item.alias.code);
    if (!account || used.has(account.id)) continue;
    used.add(account.id);
    found.push(account);
  }
  return found;
}

async function tryQuickTransfer(chatId, text) {
  const raw = String(text || '').trim();
  const m = raw.match(/^\/?(transferencia|traspaso)\s+(.+)$/i);
  if (!m) return null;
  const rest = m[2].trim();
  const amountMatch = rest.match(/(\d+(?:[.,]\d{1,2})?)/);
  const amount = amountMatch ? parseMoney(amountMatch[1]) : null;
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const accounts = await listCashAccounts();
  const route = rest.match(/\bde\s+(.+?)\s+a\s+(.+)$/i);
  let fromAcc = null;
  let toAcc = null;
  if (route) {
    fromAcc = findAccountByAlias(accounts, route[1]);
    toAcc = findAccountByAlias(accounts, route[2]);
  } else {
    const hits = findAccountsInText(accounts, rest);
    if (hits.length >= 2) {
      fromAcc = hits[0];
      toAcc = hits[1];
    }
  }
  const unitGuess = findUnitInText(rest.replace(amountMatch[0], ' '));
  if (!fromAcc || !toAcc || fromAcc.id === toAcc.id || !unitGuess) return null;

  const draft = {
    ...emptyDraft('transferencia'),
    amount,
    from_account_id: fromAcc.id,
    from_account_name: fromAcc.account_name,
    to_account_id: toAcc.id,
    to_account_name: toAcc.account_name,
    business_unit: unitGuess,
    notes: rest
  };
  setSession(chatId, {
    type: 'cash',
    step: 'confirm',
    draft,
    accounts
  });
  return {
    reply: `${summary(draft)}\n\n¿Guardar?`,
    replyMarkup: confirmKeyboard()
  };
}

async function afterAccount(chatId, session) {
  setSession(chatId, { ...session, step: 'unit' });
  return {
    reply: `${summary(session.draft)}\n\n¿De qué *unidad* es?`,
    replyMarkup: unitKeyboard(session.draft.kind === 'transferencia')
  };
}

async function afterUnit(chatId, session) {
  if (session.draft.kind === 'transferencia') {
    return askNotes(chatId, session);
  }
  if (session.draft.kind === 'egreso') {
    setSession(chatId, { ...session, step: 'expense_type' });
    return {
      reply: `${summary(session.draft)}\n\n¿Qué tipo de egreso?`,
      replyMarkup: expenseTypeKeyboard()
    };
  }
  return askContract(chatId, session);
}

function askContract(chatId, session) {
  setSession(chatId, { ...session, step: 'contract' });
  return {
    reply: `${summary(session.draft)}\n\nSi es de un contrato, escribe el *folio*.`,
    replyMarkup: skipContractKeyboard()
  };
}

function askNotes(chatId, session) {
  setSession(chatId, { ...session, step: 'notes' });
  return {
    reply: `${summary(session.draft)}\n\nNota opcional. Escríbela o sáltala.`,
    replyMarkup: skipNotesKeyboard()
  };
}

function askConfirm(chatId, session) {
  setSession(chatId, { ...session, step: 'confirm' });
  return {
    reply: `${summary(session.draft)}\n\n¿Guardar?`,
    replyMarkup: confirmKeyboard()
  };
}

async function handleCashText(chatId, text) {
  const session = getSession(chatId);
  if (!session || session.type !== 'cash') {
    return { reply: 'No hay registro de caja activo. Escribe /ingreso o /egreso.' };
  }
  const draft = session.draft || emptyDraft();

  if (session.step === 'kind') {
    const t = text.toLowerCase();
    if (t.includes('ingreso') || t === '1') {
      session.draft.kind = 'ingreso';
      setSession(chatId, { ...session, step: 'amount', draft: session.draft });
      return { reply: '💵 *Ingreso*\n\nEscribe el *monto*. Ejemplo: `1500`' };
    }
    if (t.includes('egreso') || t.includes('gasto') || t === '2') {
      session.draft.kind = 'egreso';
      setSession(chatId, { ...session, step: 'amount', draft: session.draft });
      return { reply: '🧾 *Egreso*\n\nEscribe el *monto*. Ejemplo: `800`' };
    }
    if (t.includes('transfer') || t.includes('traspaso') || t === '3') {
      session.draft.kind = 'transferencia';
      setSession(chatId, { ...session, step: 'amount', draft: session.draft });
      return { reply: '🔁 *Transferencia*\n\nEscribe el *monto*. Ejemplo: `1500`' };
    }
    return { reply: 'Elige Ingreso, Egreso o Transferencia.', replyMarkup: kindKeyboard() };
  }

  if (session.step === 'amount') {
    const amount = parseMoney(text);
    if (!Number.isFinite(amount) || amount <= 0) {
      return { reply: 'Monto inválido. Ejemplo: `1500`' };
    }
    draft.amount = amount;
    if (draft.kind === 'transferencia') {
      setSession(chatId, { ...session, step: 'from_account', draft });
      return {
        reply: `Monto: *${money(amount)}*\n\n¿De qué *cuenta* sale el dinero?`,
        replyMarkup: accountKeyboard(session.accounts || [])
      };
    }
    setSession(chatId, { ...session, step: 'account', draft });
    return {
      reply: `Monto: *${money(amount)}*\n\n¿A qué *cuenta* entra o sale?`,
      replyMarkup: accountKeyboard(session.accounts || [])
    };
  }

  if (session.step === 'from_account' || session.step === 'to_account') {
    const account = findAccountByAlias(session.accounts || [], text);
    const excludeId = session.step === 'to_account' ? draft.from_account_id : null;
    if (!account || (excludeId && Number(account.id) === Number(excludeId))) {
      return {
        reply: session.step === 'to_account'
          ? 'Elige una cuenta destino distinta.'
          : 'No reconocí la cuenta. Elige un botón o escribe BBVA, Banorte, Efectivo…',
        replyMarkup: accountKeyboard(session.accounts || [], excludeId)
      };
    }
    if (session.step === 'from_account') {
      draft.from_account_id = account.id;
      draft.from_account_name = account.account_name;
      setSession(chatId, { ...session, step: 'to_account', draft });
      return {
        reply: `${summary(draft)}\n\n¿A qué *cuenta* entra el dinero?`,
        replyMarkup: accountKeyboard(session.accounts || [], account.id)
      };
    }
    draft.to_account_id = account.id;
    draft.to_account_name = account.account_name;
    session.draft = draft;
    return afterAccount(chatId, session);
  }

  if (session.step === 'account') {
    const account = findAccountByAlias(session.accounts || [], text);
    if (!account) {
      return {
        reply: 'No reconocí la cuenta. Elige un botón o escribe BBVA, Banorte, Efectivo…',
        replyMarkup: accountKeyboard(session.accounts || [])
      };
    }
    draft.account_id = account.id;
    draft.account_name = account.account_name;
    session.draft = draft;
    return afterAccount(chatId, session);
  }

  if (session.step === 'unit') {
    const unit = knownUnit(text);
    if (!unit) {
      return {
        reply: 'Elige la unidad.',
        replyMarkup: unitKeyboard(draft.kind === 'transferencia')
      };
    }
    draft.business_unit = unit;
    session.draft = draft;
    return afterUnit(chatId, session);
  }

  if (session.step === 'expense_type') {
    draft.expense_type = text.trim() || 'Otro';
    session.draft = draft;
    return askContract(chatId, session);
  }

  if (session.step === 'contract') {
    const contract = await findContractByFolio(text);
    if (!contract) {
      return {
        reply: 'No encontré ese folio. Escríbelo de nuevo o pulsa Sin contrato.',
        replyMarkup: skipContractKeyboard()
      };
    }
    draft.contract_id = contract.id;
    draft.contract_number = contract.contract_number;
    session.draft = draft;
    return askNotes(chatId, session);
  }

  if (session.step === 'notes') {
    draft.notes = text.trim();
    session.draft = draft;
    return askConfirm(chatId, session);
  }

  if (session.step === 'confirm') {
    return { reply: 'Confirma con el botón Guardar.', replyMarkup: confirmKeyboard() };
  }

  return { reply: 'Escribe /ingreso o /egreso para empezar.' };
}

async function handleCashCallback(chatId, data) {
  if (data === 'cash_cancel') {
    clearSession(chatId);
    return { reply: 'Listo, cancelado. Escribe /ingreso, /egreso o /caja.' };
  }

  const session = getSession(chatId);
  if (!session || session.type !== 'cash') {
    return { reply: 'Ese registro ya no está activo. Escribe /ingreso o /egreso.' };
  }
  const draft = session.draft || emptyDraft();

  if (data === 'cash_kind_in' || data === 'cash_kind_out' || data === 'cash_kind_transfer') {
    draft.kind = data === 'cash_kind_out'
      ? 'egreso'
      : data === 'cash_kind_transfer'
        ? 'transferencia'
        : 'ingreso';
    setSession(chatId, { ...session, step: 'amount', draft });
    const title = draft.kind === 'egreso'
      ? '🧾 *Egreso*'
      : draft.kind === 'transferencia'
        ? '🔁 *Transferencia*'
        : '💵 *Ingreso*';
    return {
      reply: `${title}\n\nEscribe el *monto*. Ejemplo: \`1500\``
    };
  }

  if (data.startsWith('cash_acc_')) {
    const id = parseInt(data.replace('cash_acc_', ''), 10);
    const account = (session.accounts || []).find((a) => Number(a.id) === id);
    if (!account) {
      return { reply: 'Cuenta no válida.', replyMarkup: accountKeyboard(session.accounts || []) };
    }
    if (session.step === 'from_account') {
      draft.from_account_id = account.id;
      draft.from_account_name = account.account_name;
      setSession(chatId, { ...session, step: 'to_account', draft });
      return {
        reply: `${summary(draft)}\n\n¿A qué *cuenta* entra el dinero?`,
        replyMarkup: accountKeyboard(session.accounts || [], account.id)
      };
    }
    if (session.step === 'to_account') {
      if (Number(account.id) === Number(draft.from_account_id)) {
        return {
          reply: 'Elige una cuenta destino distinta.',
          replyMarkup: accountKeyboard(session.accounts || [], draft.from_account_id)
        };
      }
      draft.to_account_id = account.id;
      draft.to_account_name = account.account_name;
      session.draft = draft;
      return afterAccount(chatId, session);
    }
    draft.account_id = account.id;
    draft.account_name = account.account_name;
    session.draft = draft;
    return afterAccount(chatId, session);
  }

  if (data.startsWith('cash_unit_')) {
    const value = data.replace('cash_unit_', '');
    if (draft.kind === 'transferencia' && value === 'NONE') {
      return { reply: 'Elige la unidad.', replyMarkup: unitKeyboard(true) };
    }
    draft.business_unit = value === 'NONE' ? null : value;
    session.draft = draft;
    return afterUnit(chatId, session);
  }

  if (data.startsWith('cash_type_')) {
    draft.expense_type = data.replace('cash_type_', '');
    session.draft = draft;
    return askContract(chatId, session);
  }

  if (data === 'cash_skip_contract') {
    session.draft = draft;
    return askNotes(chatId, session);
  }

  if (data === 'cash_skip_notes') {
    session.draft = draft;
    return askConfirm(chatId, session);
  }

  if (data === 'cash_confirm_yes' && session.step === 'confirm') {
    clearSession(chatId);
    if (draft.kind === 'transferencia') {
      return { createTransfer: { ...draft }, reply: 'Guardando…' };
    }
    return { createCash: { ...draft }, reply: 'Guardando…' };
  }

  return { reply: 'Opción no válida. Escribe /ingreso o /egreso.' };
}

function hasActiveCashWizard(chatId) {
  const s = getSession(chatId);
  return Boolean(s && s.type === 'cash');
}

module.exports = {
  startCashWizard,
  startTransferWizard,
  startCashBalance,
  handleCashText,
  handleCashCallback,
  hasActiveCashWizard,
  tryQuickCash,
  tryQuickTransfer
};
