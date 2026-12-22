const pool = require('../config/db');
const { vehicleCodeToBusinessUnit, normalizeBusinessUnit } = require('./businessUnits');

function parseNotes(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw));
  } catch {
    return {};
  }
}

async function resolveUnitForVehicleId(vehicleId) {
  const id = parseInt(vehicleId, 10);
  if (!Number.isFinite(id)) return null;
  const v = await pool.query(
    'SELECT vehicle_code, license_plate FROM vehicles WHERE id = $1',
    [id]
  );
  const row = v.rows[0];
  if (!row) return null;
  return vehicleCodeToBusinessUnit(row.vehicle_code) || vehicleCodeToBusinessUnit(row.license_plate);
}

async function resolveUnitForContractId(contractId) {
  const id = parseInt(contractId, 10);
  if (!Number.isFinite(id)) return null;

  const assigned = await pool.query(
    `SELECT v.vehicle_code
     FROM assignments a
     JOIN vehicles v ON v.id = a.vehicle_id
     WHERE a.contract_id = $1
     ORDER BY a.id ASC
     LIMIT 1`,
    [id]
  );
  const fromAssignment = vehicleCodeToBusinessUnit(assigned.rows[0]?.vehicle_code);
  if (fromAssignment) return fromAssignment;

  const c = await pool.query(
    'SELECT vehicle_name, notes FROM contracts WHERE id = $1',
    [id]
  );
  const row = c.rows[0];
  if (!row) return null;
  const notes = parseNotes(row.notes);
  const fromNotes =
    vehicleCodeToBusinessUnit(notes?.vehicle?.vehicle_code) ||
    vehicleCodeToBusinessUnit(notes?.vehicle?.license_plate);
  if (fromNotes) return fromNotes;
  return vehicleCodeToBusinessUnit(row.vehicle_name) || null;
}

function pickBusinessUnit(explicit, fallback) {
  return normalizeBusinessUnit(explicit) || fallback || null;
}

module.exports = {
  resolveUnitForVehicleId,
  resolveUnitForContractId,
  pickBusinessUnit
};
