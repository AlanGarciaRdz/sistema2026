const pool = require('../config/db');
const { ensureCashAccounts } = require('./ensureCashAccounts');

const OPENING_MARKER = 'opening_balance_2026_12_21';
const ALAN_SPLIT_MARKER = 'opening_balance_bbva_alan_split_2026_12_21';
const ALAN_CLEANUP_MARKER = 'bbva_alan_unit_cleanup_2026_12_21';
const CARREON_CLEANUP_MARKER = 'bbva_carreon_unit_cleanup_2026_12_21';
const BBVA_CLEANUP_MARKER = 'bbva_empresarial_unit_cleanup_2026_12_21';
const BANORTE_CLEANUP_MARKER = 'banorte_roja_unit_cleanup_2026_12_21';
const CASH_CLEANUP_MARKER = 'efectivo_unit_cleanup_2026_12_22';
const BBVA_INV_CLEANUP_MARKER = 'bbva_inv_unit_cleanup_2026_12_22';
const PAYMENT_TYPE = 'Ajuste de saldo';
const EXPENSE_TYPE = 'Ajuste de saldo';

/** Desglose real de BBVA Alan: total 108,342.70 */
const ALAN_UNIT_TARGETS = {
  'SIN ASIGNAR': 62752,
  SUBURBAN_2022: 44301,
  SPRINTER_2026: 1289.7
};

/** Todo el saldo de BBVA Carreon queda en Sprinter 2026. */
const CARREON_UNIT_TARGETS = {
  SPRINTER_2026: 10000
};

/** Desglose real de BBVA Empresarial: total 87,801.00 */
const BBVA_UNIT_TARGETS = {
  IVA: 15000,
  'CRAFTER 2024': 18301,
  SUBURBAN_2022: 8500,
  'CRAFTER 2025': 28000,
  SPRINTER_2026: 18000
};

/** Todo el saldo de Banorte Roja queda en Crafter 2024. */
const BANORTE_UNIT_TARGETS = {
  'CRAFTER 2024': 1500
};

/** Desglose real de Efectivo: total 176,250.00 */
const CASH_UNIT_TARGETS = {
  SUBURBAN_2022: 8000,
  'STAREX 2019': 44500,
  TRANSIT_2018: 22800,
  'CRAFTER 2025': 5600,
  'CRAFTER 2024': 14000,
  SPRINTER_2026: 67400,
  NOMINA: 13950
};

/** Desglose real de BBVA Empresarial Inversión: total 490,638.79 */
const BBVA_INV_UNIT_TARGETS = {
  SUBURBAN_2022: 25000,
  'CRAFTER 2024': 130000,
  'CRAFTER 2025': 130000,
  SPRINTER_2026: 110000,
  'STAREX 2019': 80000,
  IVA: 15638.79
};

/** Saldos reales de apertura. Se aplican una sola vez por cuenta. */
const TARGETS = [
  { code: 'HEY', balance: 304508.19 },
  { code: 'HEY-INV', balance: 26170.77 },
  {
    code: 'BBVA',
    balance: 87801,
    splits: [
      { unit: 'IVA', amount: 15000 },
      { unit: 'CRAFTER 2024', amount: 18301 },
      { unit: 'SUBURBAN_2022', amount: 8500 },
      { unit: 'CRAFTER 2025', amount: 28000 },
      { unit: 'SPRINTER_2026', amount: 18000 }
    ]
  },
  {
    code: 'BBVA-INV',
    balance: 490638.79,
    splits: [
      { unit: 'SUBURBAN_2022', amount: 25000 },
      { unit: 'CRAFTER 2024', amount: 130000 },
      { unit: 'CRAFTER 2025', amount: 130000 },
      { unit: 'SPRINTER_2026', amount: 110000 },
      { unit: 'STAREX 2019', amount: 80000 },
      { unit: 'IVA', amount: 15638.79 }
    ]
  },
  {
    code: 'BBVA ALAN',
    balance: 108342.7,
    splits: [
      { unit: 'SIN ASIGNAR', amount: 62752 },
      { unit: 'SUBURBAN_2022', amount: 44301 },
      { unit: 'SPRINTER_2026', amount: 1289.7 }
    ]
  },
  { code: 'BBVA CARREON', balance: 10000, unit: 'SPRINTER_2026' },
  { code: 'BANAMEX', balance: 148019.22 },
  { code: 'BANORTE', balance: 1500, unit: 'CRAFTER 2024' },
  { code: 'BANORTE-INV', balance: 1500 },
  {
    code: 'CASH',
    balance: 176250,
    splits: [
      { unit: 'SUBURBAN_2022', amount: 8000 },
      { unit: 'STAREX 2019', amount: 44500 },
      { unit: 'TRANSIT_2018', amount: 22800 },
      { unit: 'CRAFTER 2025', amount: 5600 },
      { unit: 'CRAFTER 2024', amount: 14000 },
      { unit: 'SPRINTER_2026', amount: 67400 },
      { unit: 'NOMINA', amount: 13950 }
    ]
  },
  { code: 'CLARA', balance: -25000 }
];

function roundMoney(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function paymentMethodForAccount(account) {
  const type = String(account?.account_type || '').toLowerCase();
  const code = String(account?.account_code || '').toUpperCase();
  if (code === 'CASH' || type.includes('efectivo')) return 'Efectivo';
  if (code === 'CLARA' || type.includes('tarjeta')) return 'Tarjeta';
  return 'Transferencia';
}

async function accountHasOpening(client, account) {
  if (String(account.notes || '').includes(OPENING_MARKER)) return true;
  const found = await client.query(
    `SELECT 1 FROM payments
     WHERE payment_account_id = $1 AND COALESCE(notes, '') LIKE $2
     UNION ALL
     SELECT 1 FROM expenses
     WHERE payment_account_id = $1 AND COALESCE(notes, '') LIKE $2
     LIMIT 1`,
    [account.id, `%${OPENING_MARKER}%`]
  );
  return found.rows.length > 0;
}

async function currentBalance(client, accountId) {
  const result = await client.query(
    `SELECT
       COALESCE((SELECT SUM(amount) FROM payments WHERE payment_account_id = $1), 0)
       - COALESCE((SELECT SUM(amount) FROM expenses WHERE payment_account_id = $1), 0)
       AS balance`,
    [accountId]
  );
  return roundMoney(result.rows[0].balance);
}

async function stampAccount(client, accountId, notes, marker = OPENING_MARKER) {
  const next = String(notes || '').includes(marker)
    ? notes
    : `${notes ? `${notes} | ` : ''}${marker}`;
  await client.query(
    `UPDATE payment_accounts
     SET notes = $1, updated_at = CURRENT_TIMESTAMP
     WHERE id = $2`,
    [next, accountId]
  );
}

async function insertAdjustment(client, account, amount, unit, notes) {
  const value = roundMoney(amount);
  if (value > 0) {
    await client.query(
      `INSERT INTO payments (
         payment_type, amount, payment_method, payment_account_id,
         payment_date, notes, business_unit
       ) VALUES ($1, $2, $3, $4, CURRENT_DATE, $5, $6)`,
      [
        PAYMENT_TYPE,
        value,
        paymentMethodForAccount(account),
        account.id,
        notes,
        unit || null
      ]
    );
    return;
  }
  if (value < 0) {
    await client.query(
      `INSERT INTO expenses (
         expense_type, amount, payment_account_id, business_unit,
         expense_date, notes, validation_status
       ) VALUES ($1, $2, $3, $4, CURRENT_DATE, $5, 'approved')`,
      [EXPENSE_TYPE, Math.abs(value), account.id, unit || null, notes]
    );
  }
}

async function unitBalance(client, accountId, unit) {
  const result = await client.query(
    `SELECT
       COALESCE((
         SELECT SUM(amount) FROM payments
         WHERE payment_account_id = $1
           AND COALESCE(NULLIF(TRIM(business_unit), ''), 'SIN ASIGNAR') = $2
       ), 0)
       - COALESCE((
         SELECT SUM(amount) FROM expenses
         WHERE payment_account_id = $1
           AND COALESCE(NULLIF(TRIM(business_unit), ''), 'SIN ASIGNAR') = $2
       ), 0) AS balance`,
    [accountId, unit]
  );
  return roundMoney(result.rows[0].balance);
}

async function accountHasMarker(client, account, marker) {
  if (String(account.notes || '').includes(marker)) return true;
  const found = await client.query(
    `SELECT 1 FROM payments
     WHERE payment_account_id = $1 AND COALESCE(notes, '') LIKE $2
     UNION ALL
     SELECT 1 FROM expenses
     WHERE payment_account_id = $1 AND COALESCE(notes, '') LIKE $2
     LIMIT 1`,
    [account.id, `%${marker}%`]
  );
  return found.rows.length > 0;
}

/**
 * BBVA Alan: el banco tiene 108,342.70 y 44,301.00 corresponden a Suburban.
 * Si la apertura anterior dejó 44,301 como total, se corrige una sola vez.
 */
async function applyAlanSplitCorrection(client) {
  const accRes = await client.query(
    `SELECT * FROM payment_accounts
     WHERE UPPER(TRIM(account_code)) = 'BBVA ALAN'
     ORDER BY id ASC
     LIMIT 1`
  );
  const account = accRes.rows[0];
  if (!account) return;
  if (await accountHasMarker(client, account, ALAN_SPLIT_MARKER)) return;

  const suburbanCurrent = await unitBalance(client, account.id, 'SUBURBAN_2022');
  const suburbanDelta = roundMoney(44301 - suburbanCurrent);
  const notesSuburban = JSON.stringify({
    opening_balance: ALAN_SPLIT_MARKER,
    unit: 'SUBURBAN_2022',
    target: 44301,
    previous: suburbanCurrent
  });
  await insertAdjustment(client, account, suburbanDelta, 'SUBURBAN_2022', notesSuburban);

  const totalAfterSuburban = roundMoney((await currentBalance(client, account.id)));
  const totalDelta = roundMoney(108342.7 - totalAfterSuburban);
  const notesTotal = JSON.stringify({
    opening_balance: ALAN_SPLIT_MARKER,
    unit: 'GENERAL',
    target: 108342.7,
    previous: totalAfterSuburban
  });
  await insertAdjustment(client, account, totalDelta, 'GENERAL', notesTotal);

  await stampAccount(client, account.id, account.notes, ALAN_SPLIT_MARKER);
}

async function listAccountUnitBalances(client, accountId) {
  const result = await client.query(
    `SELECT COALESCE(NULLIF(TRIM(m.business_unit), ''), 'SIN ASIGNAR') AS business_unit,
            COALESCE(SUM(m.delta), 0)::numeric AS balance
     FROM (
       SELECT business_unit, amount AS delta FROM payments WHERE payment_account_id = $1
       UNION ALL
       SELECT business_unit, -amount AS delta FROM expenses WHERE payment_account_id = $1
     ) m
     GROUP BY 1`,
    [accountId]
  );
  return result.rows.map((row) => ({
    businessUnit: row.business_unit,
    balance: roundMoney(row.balance)
  }));
}

/**
 * Reasigna el desglose de una cuenta a las unidades reales.
 * Conserva el total y no reescribe el historial.
 */
async function applyAccountUnitCleanup(client, accountCode, marker, targets) {
  const accRes = await client.query(
    `SELECT * FROM payment_accounts
     WHERE UPPER(TRIM(account_code)) = UPPER(TRIM($1))
     ORDER BY id ASC
     LIMIT 1`,
    [accountCode]
  );
  const account = accRes.rows[0];
  if (!account) return;
  if (await accountHasMarker(client, account, marker)) return;

  const currentUnits = await listAccountUnitBalances(client, account.id);
  const seen = new Set();

  for (const row of currentUnits) {
    seen.add(row.businessUnit);
    const target = Object.prototype.hasOwnProperty.call(targets, row.businessUnit)
      ? targets[row.businessUnit]
      : 0;
    const delta = roundMoney(target - row.balance);
    if (Math.abs(delta) < 0.005) continue;
    await insertAdjustment(
      client,
      account,
      delta,
      row.businessUnit,
      JSON.stringify({
        opening_balance: marker,
        unit: row.businessUnit,
        target,
        previous: row.balance
      })
    );
  }

  for (const [unit, target] of Object.entries(targets)) {
    if (seen.has(unit)) continue;
    await insertAdjustment(
      client,
      account,
      target,
      unit,
      JSON.stringify({
        opening_balance: marker,
        unit,
        target,
        previous: 0
      })
    );
  }

  await stampAccount(client, account.id, account.notes, marker);
}

async function applyAlanUnitCleanup(client) {
  await applyAccountUnitCleanup(client, 'BBVA ALAN', ALAN_CLEANUP_MARKER, ALAN_UNIT_TARGETS);
}

async function applyCarreonUnitCleanup(client) {
  await applyAccountUnitCleanup(client, 'BBVA CARREON', CARREON_CLEANUP_MARKER, CARREON_UNIT_TARGETS);
}

async function applyBbvaUnitCleanup(client) {
  await applyAccountUnitCleanup(client, 'BBVA', BBVA_CLEANUP_MARKER, BBVA_UNIT_TARGETS);
}

async function applyBanorteUnitCleanup(client) {
  await applyAccountUnitCleanup(client, 'BANORTE', BANORTE_CLEANUP_MARKER, BANORTE_UNIT_TARGETS);
}

async function applyCashUnitCleanup(client) {
  await applyAccountUnitCleanup(client, 'CASH', CASH_CLEANUP_MARKER, CASH_UNIT_TARGETS);
}

async function applyBbvaInvUnitCleanup(client) {
  await applyAccountUnitCleanup(client, 'BBVA-INV', BBVA_INV_CLEANUP_MARKER, BBVA_INV_UNIT_TARGETS);
}

async function ensureOpeningBalances() {
  if (String(process.env.APPLY_OPENING_BALANCES || '1') === '0') return;
  await ensureCashAccounts();

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const target of TARGETS) {
      const accRes = await client.query(
        `SELECT * FROM payment_accounts
         WHERE UPPER(TRIM(account_code)) = UPPER(TRIM($1))
         ORDER BY id ASC
         LIMIT 1`,
        [target.code]
      );
      const account = accRes.rows[0];
      if (!account) continue;
      if (await accountHasOpening(client, account)) continue;

      const current = await currentBalance(client, account.id);
      const desired = roundMoney(target.balance);
      const notes = JSON.stringify({
        opening_balance: OPENING_MARKER,
        target: desired,
        previous: current
      });

      if (Array.isArray(target.splits) && target.splits.length > 0 && current === 0) {
        for (const split of target.splits) {
          await insertAdjustment(
            client,
            account,
            split.amount,
            split.unit,
            JSON.stringify({
              opening_balance: OPENING_MARKER,
              unit: split.unit,
              target: split.amount
            })
          );
        }
      } else {
        const delta = roundMoney(desired - current);
        await insertAdjustment(client, account, delta, target.unit || null, notes);
      }

      await stampAccount(client, account.id, account.notes);
    }

    await applyAlanSplitCorrection(client);
    await applyAlanUnitCleanup(client);
    await applyCarreonUnitCleanup(client);
    await applyBbvaUnitCleanup(client);
    await applyBanorteUnitCleanup(client);
    await applyCashUnitCleanup(client);
    await applyBbvaInvUnitCleanup(client);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  ensureOpeningBalances,
  OPENING_MARKER,
  ALAN_SPLIT_MARKER,
  ALAN_CLEANUP_MARKER,
  CARREON_CLEANUP_MARKER,
  BBVA_CLEANUP_MARKER,
  BANORTE_CLEANUP_MARKER,
  CASH_CLEANUP_MARKER,
  BBVA_INV_CLEANUP_MARKER,
  PAYMENT_TYPE,
  EXPENSE_TYPE,
  TARGETS
};
