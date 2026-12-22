const { randomUUID } = require('crypto');
const pool = require('../config/db');
const { normalizeBusinessUnit } = require('./businessUnits');

const PAYMENT_TYPE_INTERNAL = 'Transferencia interna';
const EXPENSE_TYPE_INTERNAL = 'Transferencia entre cuentas';

function parseNotesJson(notes) {
  try {
    return JSON.parse(notes || '{}');
  } catch {
    return {};
  }
}

/** Elimina el egreso pareja de un pago de transferencia (mismo transfer_pair_id). */
async function deletePairExpenseForPayment(paymentNotes) {
  const j = parseNotesJson(paymentNotes);
  if (!j.transfer_pair_id) return;
  await pool.query(
    `DELETE FROM expenses WHERE expense_type = $1 AND (notes::jsonb->>'transfer_pair_id') = $2`,
    [EXPENSE_TYPE_INTERNAL, j.transfer_pair_id]
  );
}

/** Elimina el ingreso pareja de un egreso de transferencia. */
async function deletePairPaymentForExpense(expenseNotes) {
  const j = parseNotesJson(expenseNotes);
  if (!j.transfer_pair_id) return;
  await pool.query(
    `DELETE FROM payments WHERE payment_type = $1 AND (notes::jsonb->>'transfer_pair_id') = $2`,
    [PAYMENT_TYPE_INTERNAL, j.transfer_pair_id]
  );
}

/**
 * Traspaso entre cuentas reales. La misma unidad sale del origen y entra al destino.
 */
async function createAccountTransferRecord({
  fromAccountId,
  toAccountId,
  amount,
  transferDate,
  note,
  businessUnit
}) {
  const fromId = parseInt(fromAccountId, 10);
  const toId = parseInt(toAccountId, 10);
  const amt = parseFloat(amount);
  const unit = normalizeBusinessUnit(businessUnit);

  if (!Number.isFinite(fromId) || !Number.isFinite(toId) || fromId === toId) {
    const err = new Error('Seleccione dos cuentas distintas');
    err.status = 400;
    throw err;
  }
  if (!Number.isFinite(amt) || amt <= 0) {
    const err = new Error('Monto inválido');
    err.status = 400;
    throw err;
  }
  if (!unit) {
    const err = new Error('Seleccione la unidad de negocio');
    err.status = 400;
    throw err;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const accRows = await client.query(
      `SELECT id, account_name, bank_name FROM payment_accounts WHERE id IN ($1, $2)`,
      [fromId, toId]
    );
    if (accRows.rows.length !== 2) {
      const err = new Error('Una o ambas cuentas no existen');
      err.status = 400;
      throw err;
    }

    const fromAcc = accRows.rows.find((r) => r.id === fromId);
    const toAcc = accRows.rows.find((r) => r.id === toId);
    const pairId = randomUUID();
    const dateStr = transferDate || new Date().toISOString().slice(0, 10);
    const baseMeta = note && String(note).trim() ? { user_note: String(note).trim() } : {};

    const expenseNotes = JSON.stringify({
      transfer_pair_id: pairId,
      transfer_to_account_id: toId,
      transfer_to_name: toAcc.account_name,
      business_unit: unit,
      ...baseMeta
    });
    const paymentNotes = JSON.stringify({
      transfer_pair_id: pairId,
      transfer_from_account_id: fromId,
      transfer_from_name: fromAcc.account_name,
      business_unit: unit,
      ...baseMeta
    });

    await client.query(
      `INSERT INTO expenses (
        contract_id, expense_type, amount, payment_account_id,
        business_unit, expense_date, notes, validation_status, driver_payment_method
      ) VALUES (NULL, $1, $2, $3, $4, $5, $6, 'approved', NULL)`,
      [EXPENSE_TYPE_INTERNAL, amt, fromId, unit, dateStr, expenseNotes]
    );

    await client.query(
      `INSERT INTO payments (
        contract_id, contract_number, payment_type, amount, payment_method,
        payment_account_id, payment_date, invoice_number, iva_amount, notes, business_unit
      ) VALUES (NULL, NULL, $1, $2, $3, $4, $5, NULL, NULL, $6, $7)`,
      [PAYMENT_TYPE_INTERNAL, amt, 'Transferencia', toId, dateStr, paymentNotes, unit]
    );

    await client.query('COMMIT');
    return {
      transfer_pair_id: pairId,
      from: fromAcc,
      to: toAcc,
      amount: amt,
      business_unit: unit,
      transfer_date: dateStr
    };
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {}
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  PAYMENT_TYPE_INTERNAL,
  EXPENSE_TYPE_INTERNAL,
  parseNotesJson,
  deletePairExpenseForPayment,
  deletePairPaymentForExpense,
  createAccountTransferRecord
};
