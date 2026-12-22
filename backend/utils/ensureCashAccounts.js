const pool = require('../config/db');
const { vehicleCodeToBusinessUnit } = require('./businessUnits');

let ready = false;

function fields(a) {
  return {
    bank: String(a.bank_name || '').toUpperCase(),
    code: String(a.account_code || '').trim().toUpperCase(),
    name: String(a.account_name || '')
      .toUpperCase()
      .normalize('NFD')
      .replace(/\p{M}/gu, ''),
    fund: String(a.fund_kind || '').toLowerCase()
  };
}

function isInversion(a) {
  const { bank, code, name, fund } = fields(a);
  return (
    fund === 'inversion' ||
    code.endsWith('-INV') ||
    code.includes('INVERSION') ||
    name.includes('INVERSION') ||
    bank.includes('INVERSION')
  );
}

function isSprinterBanorte(a) {
  const { bank, code, name } = fields(a);
  return (
    bank.includes('BANORTE SPRINTER') ||
    name.includes('BANORTE SPRINTER') ||
    code === 'BANORTE-SPRINTER' ||
    /^BANORTE-10/.test(code)
  );
}

const PARENTS = [
  {
    code: 'BBVA-INV',
    name: 'BBVA Empresarial Inversión',
    bank: 'BBVA Bancomer Inversion',
    type: 'Banco',
    fundKind: 'inversion',
    match: (a) => {
      const { bank, code, name } = fields(a);
      if (!isInversion(a)) return false;
      if (bank.includes('ALAN') || name.includes('ALAN') || bank.includes('CARREON') || name.includes('CARREON')) {
        return false;
      }
      return code === 'BBVA-INV' || code.startsWith('BBVA-INV') || name.includes('BBVA') || bank.includes('BBVA');
    }
  },
  {
    code: 'HEY-INV',
    name: 'Hey Banco Inversión',
    bank: 'Hey Banco Inversion',
    type: 'Banco',
    fundKind: 'inversion',
    match: (a) => {
      const { bank, code, name } = fields(a);
      if (!isInversion(a)) return false;
      return code === 'HEY-INV' || code.startsWith('HEY-INV') || bank.includes('HEY') || name.includes('HEY');
    }
  },
  {
    code: 'BANORTE-INV',
    name: 'Banorte Inversión',
    bank: 'BANORTE INVERSION',
    type: 'Banco',
    fundKind: 'inversion',
    match: (a) => {
      const { bank, code, name } = fields(a);
      if (!isInversion(a)) return false;
      return code === 'BANORTE-INV' || code.startsWith('BANORTE-INV') || bank.includes('BANORTE') || name.includes('BANORTE');
    }
  },
  {
    code: 'BBVA',
    name: 'BBVA Empresarial',
    bank: 'BBVA Bancomer',
    type: 'Banco',
    fundKind: 'operativa',
    match: (a) => {
      const { bank, code, name } = fields(a);
      if (isInversion(a)) return false;
      if (bank.includes('ALAN') || code.startsWith('BBVA ALAN') || name.includes('ALAN')) return false;
      if (bank.includes('CARREON') || code.startsWith('BBVA CARREON') || name.includes('CARREON')) return false;
      return (
        code === 'BBVA' ||
        code.startsWith('BBVA-') ||
        bank === 'BBVA BANCOMER' ||
        name.startsWith('BBVA EMPRESARIAL')
      );
    }
  },
  {
    code: 'BBVA ALAN',
    name: 'BBVA Alan',
    bank: 'BBVA Bancomer ALAN',
    type: 'Banco',
    fundKind: 'operativa',
    match: (a) => {
      const { bank, code, name } = fields(a);
      if (isInversion(a)) return false;
      return bank.includes('ALAN') || code.startsWith('BBVA ALAN') || name.includes('BBVA ALAN');
    }
  },
  {
    code: 'BBVA CARREON',
    name: 'BBVA Carreon',
    bank: 'BBVA Bancomer CARREON',
    type: 'Banco',
    fundKind: 'operativa',
    match: (a) => {
      const { bank, code, name } = fields(a);
      if (isInversion(a)) return false;
      return bank.includes('CARREON') || code.startsWith('BBVA CARREON') || name.includes('BBVA CARREON');
    }
  },
  {
    code: 'BANORTE',
    name: 'Banorte Roja',
    bank: 'BANORTE ROJA',
    type: 'Banco',
    fundKind: 'operativa',
    match: (a) => {
      const { bank, code } = fields(a);
      if (isInversion(a)) return false;
      return (
        isSprinterBanorte(a) ||
        code === 'BANORTE' ||
        code.startsWith('BANORTE-') ||
        bank.includes('BANORTE')
      );
    }
  },
  {
    code: 'BANAMEX',
    name: 'Banamex',
    bank: 'BANAMEX',
    type: 'Banco',
    fundKind: 'operativa',
    match: (a) => {
      const { bank, code } = fields(a);
      return bank.includes('BANAMEX') || code.startsWith('BANAMEX');
    }
  },
  {
    code: 'CASH',
    name: 'Efectivo',
    bank: 'Efectivo',
    type: 'Efectivo',
    fundKind: 'operativa',
    match: (a) => {
      const { bank, code } = fields(a);
      return code === 'CASH' || code.startsWith('CASH-') || bank.includes('EFECTIVO');
    }
  },
  {
    code: 'CLARA',
    name: 'Clara',
    bank: 'STP',
    type: 'Tarjeta',
    fundKind: 'operativa',
    match: (a) => {
      const { bank, code } = fields(a);
      return code === 'CLARA' || code.startsWith('CLARA-') || bank.includes('STP');
    }
  },
  {
    code: 'HEY',
    name: 'Hey Banco',
    bank: 'Hey Banco',
    type: 'Banco',
    fundKind: 'operativa',
    match: (a) => {
      const { bank, code } = fields(a);
      if (isInversion(a)) return false;
      return code === 'HEY' || code.startsWith('HEY-') || bank.includes('HEY');
    }
  }
];

async function ensureColumns(client) {
  await client.query(`
    ALTER TABLE payment_accounts
      ADD COLUMN IF NOT EXISTS parent_account_id INTEGER REFERENCES payment_accounts(id),
      ADD COLUMN IF NOT EXISTS is_cash_account BOOLEAN DEFAULT TRUE,
      ADD COLUMN IF NOT EXISTS fund_kind VARCHAR(20) DEFAULT 'operativa'
  `);
  await client.query(`
    ALTER TABLE payments
      ADD COLUMN IF NOT EXISTS business_unit VARCHAR(100)
  `);
}

async function upsertParent(client, def) {
  const existing = await client.query(
    `SELECT id FROM payment_accounts
     WHERE UPPER(TRIM(account_code)) = UPPER(TRIM($1))
     ORDER BY id ASC
     LIMIT 1`,
    [def.code]
  );
  if (existing.rows[0]) {
    await client.query(
      `UPDATE payment_accounts SET
         account_name = $1,
         account_type = $2,
         bank_name = $3,
         business_unit = NULL,
         status = 'Active',
         is_cash_account = TRUE,
         fund_kind = $4,
         parent_account_id = NULL,
         notes = COALESCE(notes, 'Cuenta real de caja'),
         updated_at = CURRENT_TIMESTAMP
       WHERE id = $5`,
      [def.name, def.type, def.bank, def.fundKind || 'operativa', existing.rows[0].id]
    );
    return existing.rows[0].id;
  }

  const inserted = await client.query(
    `INSERT INTO payment_accounts (
       account_code, account_name, account_type, bank_name,
       business_unit, status, notes, is_cash_account, fund_kind
     ) VALUES ($1, $2, $3, $4, NULL, 'Active', 'Cuenta real de caja', TRUE, $5)
     RETURNING id`,
    [def.code, def.name, def.type, def.bank, def.fundKind || 'operativa']
  );
  return inserted.rows[0].id;
}

async function foldIntoParent(client, row, parentId) {
  await client.query(
    `UPDATE payment_accounts SET
       parent_account_id = $1,
       is_cash_account = FALSE,
       status = 'Inactive',
       updated_at = CURRENT_TIMESTAMP
     WHERE id = $2`,
    [parentId, row.id]
  );

  await client.query(
    `UPDATE payment_accounts SET
       parent_account_id = $1,
       updated_at = CURRENT_TIMESTAMP
     WHERE parent_account_id = $2`,
    [parentId, row.id]
  );

  await client.query(
    `UPDATE payments SET
       business_unit = COALESCE(NULLIF(TRIM(business_unit), ''), $1),
       payment_account_id = $2,
       updated_at = CURRENT_TIMESTAMP
     WHERE payment_account_id = $3`,
    [row.business_unit || null, parentId, row.id]
  );

  await client.query(
    `UPDATE expenses SET
       business_unit = COALESCE(NULLIF(TRIM(business_unit), ''), $1),
       payment_account_id = $2,
       updated_at = CURRENT_TIMESTAMP
     WHERE payment_account_id = $3`,
    [row.business_unit || null, parentId, row.id]
  );

  await client.query(
    `UPDATE vehicle_maintenance SET
       payment_account_id = $1,
       updated_at = CURRENT_TIMESTAMP
     WHERE payment_account_id = $2`,
    [parentId, row.id]
  );
}

/**
 * Consolida apartados por unidad en las cuentas reales de banco.
 * Idempotente: se puede correr en cada arranque.
 */
async function ensureCashAccounts() {
  if (ready) return;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await ensureColumns(client);

    const parentIds = {};
    for (const def of PARENTS) {
      parentIds[def.code] = await upsertParent(client, def);
    }

    const all = await client.query('SELECT * FROM payment_accounts');
    for (const row of all.rows) {
      const def = PARENTS.find((p) => p.match(row));
      if (!def) continue;
      const parentId = parentIds[def.code];
      if (row.id === parentId) continue;
      await foldIntoParent(client, row, parentId);
    }

    const banorteId = parentIds.BANORTE;
    const leftovers = await client.query(
      `SELECT * FROM payment_accounts
       WHERE id <> $1
         AND (
           UPPER(TRIM(account_code)) = 'BANORTE-SPRINTER'
           OR UPPER(COALESCE(account_name, '')) LIKE '%BANORTE SPRINTER%'
           OR UPPER(COALESCE(bank_name, '')) LIKE '%BANORTE SPRINTER%'
         )`,
      [banorteId]
    );
    for (const row of leftovers.rows) {
      if (row.is_cash_account === false && Number(row.parent_account_id) === Number(banorteId)) {
        continue;
      }
      await foldIntoParent(client, row, banorteId);
    }

    await client.query(
      `
      UPDATE payment_accounts
         SET is_cash_account = TRUE,
             status = 'Active',
             parent_account_id = NULL
       WHERE UPPER(TRIM(account_code)) = ANY($1::text[])
    `,
      [PARENTS.map((p) => p.code.toUpperCase())]
    );

    await backfillMovementUnits(client);

    await client.query('COMMIT');
    ready = true;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function unitFromContractRow(client, contractId, vehicleName, notesRaw) {
  if (contractId) {
    const assigned = await client.query(
      `SELECT v.vehicle_code
       FROM assignments a
       JOIN vehicles v ON v.id = a.vehicle_id
       WHERE a.contract_id = $1
       ORDER BY a.id ASC
       LIMIT 1`,
      [contractId]
    );
    const fromAssignment = vehicleCodeToBusinessUnit(assigned.rows[0]?.vehicle_code);
    if (fromAssignment) return fromAssignment;
  }
  let notes = {};
  try {
    notes = typeof notesRaw === 'string' ? JSON.parse(notesRaw || '{}') : notesRaw || {};
  } catch {
    notes = {};
  }
  return (
    vehicleCodeToBusinessUnit(notes?.vehicle?.vehicle_code) ||
    vehicleCodeToBusinessUnit(notes?.vehicle?.license_plate) ||
    vehicleCodeToBusinessUnit(vehicleName) ||
    null
  );
}

/** Completa unidad en movimientos que quedaron sin etiqueta tras consolidar cuentas. */
async function backfillMovementUnits(client) {
  const payments = await client.query(`
    SELECT p.id, p.contract_id, c.vehicle_name, c.notes
    FROM payments p
    LEFT JOIN contracts c ON c.id = p.contract_id
    WHERE NULLIF(TRIM(COALESCE(p.business_unit, '')), '') IS NULL
  `);
  for (const row of payments.rows) {
    const unit = await unitFromContractRow(client, row.contract_id, row.vehicle_name, row.notes);
    if (!unit) continue;
    await client.query(
      `UPDATE payments SET business_unit = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
      [unit, row.id]
    );
  }

  const expenses = await client.query(`
    SELECT e.id, e.contract_id, e.notes, c.vehicle_name, c.notes AS contract_notes
    FROM expenses e
    LEFT JOIN contracts c ON c.id = e.contract_id
    WHERE NULLIF(TRIM(COALESCE(e.business_unit, '')), '') IS NULL
  `);
  for (const row of expenses.rows) {
    let unit = await unitFromContractRow(
      client,
      row.contract_id,
      row.vehicle_name,
      row.contract_notes
    );
    if (!unit && row.notes) {
      try {
        const n = typeof row.notes === 'string' ? JSON.parse(row.notes) : row.notes;
        if (n?.vehicle_id) {
          const v = await client.query(
            'SELECT vehicle_code, license_plate FROM vehicles WHERE id = $1',
            [n.vehicle_id]
          );
          unit =
            vehicleCodeToBusinessUnit(v.rows[0]?.vehicle_code) ||
            vehicleCodeToBusinessUnit(v.rows[0]?.license_plate);
        }
        if (!unit && n?.vehicle_label) unit = vehicleCodeToBusinessUnit(n.vehicle_label);
      } catch {
        /* notes no JSON */
      }
    }
    if (!unit) continue;
    await client.query(
      `UPDATE expenses SET business_unit = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
      [unit, row.id]
    );
  }
}

module.exports = { ensureCashAccounts, PARENTS };
