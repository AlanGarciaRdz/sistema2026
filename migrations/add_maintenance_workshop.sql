-- Lugar del servicio (taller, refaccionaria, etc.) en el historial de mantenimiento

ALTER TABLE vehicle_maintenance
  ADD COLUMN IF NOT EXISTS workshop VARCHAR(255);

COMMENT ON COLUMN vehicle_maintenance.workshop IS
  'Dónde se hizo el servicio (taller, refaccionaria, etc.)';
