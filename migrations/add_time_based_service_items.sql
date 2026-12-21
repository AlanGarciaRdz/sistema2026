-- Servicios programados por tiempo (días), además de los que ya van por km.

ALTER TABLE vehicle_service_items
  ADD COLUMN IF NOT EXISTS schedule_basis VARCHAR(16) DEFAULT 'km',
  ADD COLUMN IF NOT EXISTS interval_days INTEGER,
  ADD COLUMN IF NOT EXISTS warn_before_days INTEGER,
  ADD COLUMN IF NOT EXISTS critical_before_days INTEGER,
  ADD COLUMN IF NOT EXISTS next_due_date DATE;
