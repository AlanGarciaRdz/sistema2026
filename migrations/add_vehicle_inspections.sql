-- Inspecciones / checklist de unidades (portal chofer + historial mantenimiento)

CREATE TABLE IF NOT EXISTS vehicle_inspections (
  id SERIAL PRIMARY KEY,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  driver_name VARCHAR(200),
  inspection_type VARCHAR(32) NOT NULL DEFAULT 'pre_trip',
  status VARCHAR(24) NOT NULL DEFAULT 'in_progress',
  mileage INTEGER,
  current_step_index INTEGER NOT NULL DEFAULT 0,
  payload JSONB NOT NULL DEFAULT '{}',
  summary JSONB,
  started_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_vehicle_inspections_vehicle_id
  ON vehicle_inspections (vehicle_id);

CREATE INDEX IF NOT EXISTS idx_vehicle_inspections_status
  ON vehicle_inspections (status);

CREATE INDEX IF NOT EXISTS idx_vehicle_inspections_completed_at
  ON vehicle_inspections (completed_at DESC NULLS LAST);

COMMENT ON TABLE vehicle_inspections IS
  'Checklist guiado capturado por choferes vía portal de unidad';
