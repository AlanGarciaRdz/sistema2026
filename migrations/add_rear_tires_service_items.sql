-- Crea «Llantas traseras» en unidades que ya tienen «Llantas delanteras» y aún no tienen traseras.

INSERT INTO vehicle_service_items (
  vehicle_id,
  title,
  item_kind,
  next_due_km,
  warn_before_km,
  critical_before_km,
  interval_km,
  last_service_km,
  last_service_date,
  is_active
)
SELECT
  front.vehicle_id,
  'Llantas traseras',
  'tires_rear',
  front.next_due_km,
  COALESCE(front.warn_before_km, 5000),
  COALESCE(front.critical_before_km, 2000),
  COALESCE(front.interval_km, 40000),
  front.last_service_km,
  front.last_service_date,
  TRUE
FROM vehicle_service_items front
WHERE front.is_active = TRUE
  AND (
    front.item_kind = 'tires_front'
    OR LOWER(front.title) LIKE '%delanter%'
  )
  AND NOT EXISTS (
    SELECT 1
    FROM vehicle_service_items rear
    WHERE rear.vehicle_id = front.vehicle_id
      AND rear.is_active = TRUE
      AND (
        rear.item_kind = 'tires_rear'
        OR LOWER(rear.title) LIKE '%traser%'
      )
  );
