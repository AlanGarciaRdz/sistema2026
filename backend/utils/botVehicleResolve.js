const pool = require('../config/db');

/** Tipo de unidad (mismo criterio aproximado que el formulario de contratos). */
function inferUnitType(vehicle, passengerCount) {
  const blob = [
    vehicle?.vehicle_type,
    vehicle?.model,
    vehicle?.brand,
    vehicle?.vehicle_code
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (/autobus|autob[uú]s|bus\b/.test(blob)) return 'Autobus';
  if (/sprinter|crafter/.test(blob)) return 'Sprinter / Crafter';
  if (/hiace|urvan|transit/.test(blob)) return 'Van Hiace / Urvan / Transit';
  if (/suburban/.test(blob)) return 'Suburban';
  if (/mini/.test(blob)) return 'Mini Van';

  const n = parseInt(passengerCount, 10) || 0;
  if (n <= 6) return 'Auto 4-6 plazas';
  if (n <= 12) return 'Mini Van';
  if (n <= 15) return 'Van Hiace / Urvan / Transit';
  if (n <= 22) return 'Sprinter / Crafter';
  return 'Autobus';
}

/**
 * Elige la unidad activa con menor capacidad que cubra a los pasajeros.
 * Si ninguna alcanza, usa la de mayor capacidad.
 */
async function resolveDefaultVehicleForPassengers(passengerCount) {
  const n = parseInt(passengerCount, 10);
  if (!Number.isFinite(n) || n <= 0) return null;

  const fit = await pool.query(
    `SELECT id, vehicle_code, license_plate, brand, model, vehicle_type, passenger_capacity, status
     FROM vehicles
     WHERE (status IS NULL OR status ILIKE 'active')
       AND passenger_capacity IS NOT NULL
       AND passenger_capacity >= $1
       AND COALESCE(vehicle_code, '') NOT ILIKE '%PROVEEDOR%'
     ORDER BY passenger_capacity ASC, id ASC
     LIMIT 1`,
    [n]
  );
  if (fit.rows[0]) {
    const v = fit.rows[0];
    return {
      ...v,
      unitType: inferUnitType(v, n),
      label: v.vehicle_code || v.license_plate || `${v.brand || ''} ${v.model || ''}`.trim()
    };
  }

  const largest = await pool.query(
    `SELECT id, vehicle_code, license_plate, brand, model, vehicle_type, passenger_capacity, status
     FROM vehicles
     WHERE (status IS NULL OR status ILIKE 'active')
       AND passenger_capacity IS NOT NULL
       AND COALESCE(vehicle_code, '') NOT ILIKE '%PROVEEDOR%'
     ORDER BY passenger_capacity DESC NULLS LAST, id ASC
     LIMIT 1`
  );
  if (largest.rows[0]) {
    const v = largest.rows[0];
    return {
      ...v,
      unitType: inferUnitType(v, n),
      label: v.vehicle_code || v.license_plate || `${v.brand || ''} ${v.model || ''}`.trim(),
      capacityWarning: true
    };
  }

  return {
    id: null,
    label: null,
    unitType: inferUnitType(null, n),
    passenger_capacity: null,
    capacityWarning: true
  };
}

module.exports = {
  inferUnitType,
  resolveDefaultVehicleForPassengers
};
