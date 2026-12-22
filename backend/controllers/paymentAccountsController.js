const pool = require('../config/db');
const { ensureCashAccounts, PARENTS } = require('../utils/ensureCashAccounts');
const { BUSINESS_UNITS } = require('../utils/businessUnits');

// Get cash accounts (default) or all including legacy apartados
const getAllPaymentAccounts = async (req, res) => {
  try {
    await ensureCashAccounts();
    const includeLegacy = String(req.query.all || '') === '1';
    const result = await pool.query(
      includeLegacy
        ? 'SELECT * FROM payment_accounts ORDER BY is_cash_account DESC NULLS LAST, account_code'
        : `SELECT * FROM payment_accounts
           WHERE COALESCE(is_cash_account, TRUE) = TRUE
             AND (status IS NULL OR status ILIKE 'active')
           ORDER BY CASE WHEN COALESCE(fund_kind, 'operativa') = 'inversion' THEN 1 ELSE 0 END, account_name`
    );
    res.json({ success: true, data: result.rows });
  } catch (error) {
    console.error('Error fetching payment accounts:', error);
    res.status(500).json({ success: false, error: error.message });
  }
};

// Get payment account by ID
const getPaymentAccountById = async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      'SELECT * FROM payment_accounts WHERE id = $1',
      [id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Payment account not found' });
    }
    
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    console.error('Error fetching payment account:', error);
    res.status(500).json({ success: false, error: error.message });
  }
};

// Create new payment account
const createPaymentAccount = async (req, res) => {
  try {
    const {
      account_code, account_name, account_type, bank_name,
      business_unit, status, notes
    } = req.body;
    
    if (!account_code || !account_name) {
      return res.status(400).json({
        success: false,
        error: 'Account code and name are required'
      });
    }
    
    const result = await pool.query(
      `INSERT INTO payment_accounts (
        account_code, account_name, account_type, bank_name,
        business_unit, status, notes, is_cash_account, fund_kind
      ) VALUES ($1, $2, $3, $4, NULL, $5, $6, TRUE, $7)
      RETURNING *`,
      [
        account_code, account_name, account_type, bank_name,
        status || 'Active', notes, req.body.fund_kind || 'operativa'
      ]
    );
    
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error) {
    console.error('Error creating payment account:', error);
    res.status(500).json({ success: false, error: error.message });
  }
};

// Update payment account
const updatePaymentAccount = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      account_code, account_name, account_type, bank_name,
      business_unit, status, notes
    } = req.body;
    
    const result = await pool.query(
      `UPDATE payment_accounts SET
        account_code = $1, account_name = $2, account_type = $3, bank_name = $4,
        business_unit = CASE
          WHEN COALESCE(is_cash_account, TRUE) THEN NULL
          ELSE $5
        END,
        status = $6, notes = $7,
        fund_kind = COALESCE($8, fund_kind),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $9
      RETURNING *`,
      [
        account_code, account_name, account_type, bank_name,
        business_unit, status, notes, req.body.fund_kind || null, id
      ]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Payment account not found' });
    }
    
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    console.error('Error updating payment account:', error);
    res.status(500).json({ success: false, error: error.message });
  }
};

// Delete payment account
const deletePaymentAccount = async (req, res) => {
  const client = await pool.connect();
  try {
    const { id } = req.params;
    await client.query('BEGIN');

    const current = await client.query(
      'SELECT * FROM payment_accounts WHERE id = $1 FOR UPDATE',
      [id]
    );
    if (current.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, error: 'Payment account not found' });
    }

    const account = current.rows[0];
    const official = PARENTS.some(
      (p) => p.code.toUpperCase() === String(account.account_code || '').trim().toUpperCase()
    );
    if (official) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        error: 'Las cuentas reales de caja no se eliminan. Puedes editarlas si hace falta.'
      });
    }

    await client.query(
      `UPDATE payment_accounts
       SET parent_account_id = NULL, updated_at = CURRENT_TIMESTAMP
       WHERE parent_account_id = $1`,
      [id]
    );

    const result = await client.query(
      'DELETE FROM payment_accounts WHERE id = $1 RETURNING *',
      [id]
    );
    await client.query('COMMIT');
    res.json({ success: true, message: 'Payment account deleted successfully', data: result.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Error deleting payment account:', error);
    res.status(500).json({ success: false, error: error.message });
  } finally {
    client.release();
  }
};

const getBusinessUnits = async (_req, res) => {
  res.json({ success: true, data: BUSINESS_UNITS });
};

module.exports = {
  getAllPaymentAccounts,
  getPaymentAccountById,
  createPaymentAccount,
  updatePaymentAccount,
  deletePaymentAccount,
  getBusinessUnits
};
