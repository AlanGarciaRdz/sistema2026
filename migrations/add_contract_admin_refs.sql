-- Folios administrativos para agrupar contratos bajo la misma OC / factura

ALTER TABLE contracts
  ADD COLUMN IF NOT EXISTS purchase_order_ref VARCHAR(100),
  ADD COLUMN IF NOT EXISTS invoice_ref VARCHAR(100);

COMMENT ON COLUMN contracts.purchase_order_ref IS
  'Folio externo de orden de compra (ej. OC-2026-014); agrupa varios contratos';
COMMENT ON COLUMN contracts.invoice_ref IS
  'Folio externo de factura (ej. FAC-A2069); agrupa varios contratos';

CREATE INDEX IF NOT EXISTS idx_contracts_purchase_order_ref
  ON contracts (purchase_order_ref)
  WHERE purchase_order_ref IS NOT NULL AND purchase_order_ref <> '';

CREATE INDEX IF NOT EXISTS idx_contracts_invoice_ref
  ON contracts (invoice_ref)
  WHERE invoice_ref IS NOT NULL AND invoice_ref <> '';
