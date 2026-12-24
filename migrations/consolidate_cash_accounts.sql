-- Cuentas reales de caja vs apartados por unidad.
-- El backend también ejecuta esta consolidación al arrancar (ensureCashAccounts).

ALTER TABLE payment_accounts
  ADD COLUMN IF NOT EXISTS parent_account_id INTEGER REFERENCES payment_accounts(id),
  ADD COLUMN IF NOT EXISTS is_cash_account BOOLEAN DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS fund_kind VARCHAR(20) DEFAULT 'operativa';

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS business_unit VARCHAR(100);
