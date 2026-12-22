const pool = require('../config/db');
const {
  computeKmServiceStatus,
  computeIntervalProgress,
  computeDaysServiceStatus,
  computeDaysIntervalProgress,
  resolveNextDueDate,
  resolveEffectiveMileage,
  toDateOnly,
  sortServiceItemsByPriority
} = require('../utils/maintenanceStatus');
const { ensureServiceTimeColumns } = require('../utils/ensureServiceTimeColumns');
const { resolveUnitForVehicleId } = require('../utils/resolveBusinessUnit');

async function queryRowsSafe(queryText, params, label) {
  try {
    const result = await pool.query(queryText, params);
    return result.rows;
  } catch (error) {
    console.warn(`[fleetMaintenance] ${label}:`, error.message);
    return [];
  }
}

const isFrontTireItem = (row) =>
  row?.item_kind === 'tires_front' || /delanter/i.test(String(row?.title || ''));

const isRearTireItem = (row) =>
  row?.item_kind === 'tires_rear' || /traser/i.test(String(row?.title || ''));

/** Si la unidad tiene llantas delanteras programadas, crea llantas traseras con los mismos km. */
async function ensureRearTireServiceItems(itemRows) {
  if (!itemRows?.length) return itemRows;

  const byVehicle = new Map();
  for (const row of itemRows) {
    const list = byVehicle.get(row.vehicle_id) || [];
    list.push(row);
    byVehicle.set(row.vehicle_id, list);
  }

  const inserted = [];
  for (const [vehicleId, items] of byVehicle) {
    if (!items.some(isFrontTireItem) || items.some(isRearTireItem)) continue;

    const front = items.find(isFrontTireItem);
    try {
      const result = await pool.query(
        `INSERT INTO vehicle_service_items (
          vehicle_id, title, item_kind, next_due_km, warn_before_km, critical_before_km,
          interval_km, last_service_km, last_service_date, is_active
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, TRUE)
        RETURNING *`,
        [
          vehicleId,
          'Llantas traseras',
          'tires_rear',
          front.next_due_km ?? null,
          front.warn_before_km ?? 5000,
          front.critical_before_km ?? 2000,
          front.interval_km ?? 40000,
          front.last_service_km ?? null,
          front.last_service_date ?? null
        ]
      );
      if (result.rows[0]) inserted.push(result.rows[0]);
    } catch (error) {
      console.warn('[fleetMaintenance] ensureRearTireServiceItems:', error.message);
    }
  }

  return inserted.length ? [...itemRows, ...inserted] : itemRows;
}

async function bumpVehicleMileageIfHigher(vehicleId, km, dateStr) {
  const n = parseInt(km, 10);
  if (!Number.isFinite(n)) return;
  const d = dateStr || new Date().toISOString().slice(0, 10);
  await pool.query(
    `UPDATE vehicles SET
       current_mileage = $1,
       current_mileage_at = $2,
       updated_at = CURRENT_TIMESTAMP
     WHERE id = $3 AND (current_mileage IS NULL OR current_mileage < $1)`,
    [n, d, vehicleId]
  );
}

function normalizeServiceDate(value) {
  if (!value) return null;
  return String(value).slice(0, 10);
}

function parseServiceKm(value) {
  if (value == null || value === '') return null;
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : null;
}

function lastServiceEventChanged(prev, next) {
  const prevKm = parseServiceKm(prev.last_service_km);
  const nextKm = parseServiceKm(next.last_service_km);
  const prevDate = normalizeServiceDate(prev.last_service_date);
  const nextDate = normalizeServiceDate(next.last_service_date);
  return prevKm !== nextKm || prevDate !== nextDate;
}

function hasLastServiceEvent(km, dateStr) {
  return parseServiceKm(km) != null || normalizeServiceDate(dateStr) != null;
}

function parseServiceCost(value) {
  if (value == null || value === '') return null;
  const n = parseFloat(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

function parseAccountId(value) {
  if (value == null || value === '') return null;
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : null;
}

async function insertMaintenanceExpense({
  maintenanceId,
  vehicleId,
  maintenanceType,
  cost,
  paymentAccountId,
  expenseDate,
  workshop
}) {
  if (!cost || cost <= 0) return;
  let vehicleLabel = 'Sin unidad';
  if (vehicleId) {
    const vResult = await pool.query(
      'SELECT vehicle_code, license_plate, brand, model FROM vehicles WHERE id = $1',
      [vehicleId]
    );
    if (vResult.rows[0]) {
      const v = vResult.rows[0];
      vehicleLabel =
        v.vehicle_code ||
        v.license_plate ||
        `${v.brand || ''} ${v.model || ''}`.trim() ||
        'Sin unidad';
    }
  }
  const expenseNotes = JSON.stringify({
    maintenance_id: maintenanceId,
    vehicle_id: vehicleId || null,
    vehicle_label: vehicleLabel,
    maintenance_type: maintenanceType || '',
    workshop: workshop || null
  });
  const unit = vehicleId ? await resolveUnitForVehicleId(vehicleId) : null;
  await pool.query(
    `INSERT INTO expenses (
      contract_id, expense_type, amount, payment_account_id,
      business_unit, expense_date, notes
    ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [null, 'Mantenimiento', cost, paymentAccountId, unit, expenseDate, expenseNotes]
  );
}

async function logServiceItemToMaintenanceHistory({
  vehicleId,
  serviceItemId,
  title,
  lastServiceKm,
  lastServiceDate,
  nextDueKm,
  intervalKm,
  notes,
  cost,
  workshop,
  paymentAccountId
}) {
  if (!vehicleId || !serviceItemId) return false;
  const km = parseServiceKm(lastServiceKm);
  const dateStr = normalizeServiceDate(lastServiceDate) || new Date().toISOString().slice(0, 10);
  if (km == null && !normalizeServiceDate(lastServiceDate)) return false;

  const userNotes = notes && String(notes).trim();
  const historyNotes = userNotes || 'Registrado desde servicio programado';
  const costNum = parseServiceCost(cost);
  const place = workshop && String(workshop).trim() ? String(workshop).trim() : null;
  const accountId = parseAccountId(paymentAccountId);

  const inserted = await pool.query(
    `INSERT INTO vehicle_maintenance (
      vehicle_id, maintenance_date, mileage, maintenance_type,
      cost, payment_account_id, workshop,
      notes, next_service_km, interval_km, service_item_id
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
    RETURNING id`,
    [
      vehicleId,
      dateStr,
      km,
      title,
      costNum,
      accountId,
      place,
      historyNotes,
      parseServiceKm(nextDueKm),
      parseServiceKm(intervalKm),
      serviceItemId
    ]
  );

  await insertMaintenanceExpense({
    maintenanceId: inserted.rows[0].id,
    vehicleId,
    maintenanceType: title,
    cost: costNum,
    paymentAccountId: accountId,
    expenseDate: dateStr,
    workshop: place
  });
  return true;
}

/** Si no cambió km/fecha, el costo y el lugar se aplican al último historial de ese servicio. */
async function attachCostToLatestServiceHistory({
  serviceItemId,
  vehicleId,
  title,
  cost,
  workshop,
  paymentAccountId
}) {
  const costNum = parseServiceCost(cost);
  const place = workshop && String(workshop).trim() ? String(workshop).trim() : null;
  const accountId = parseAccountId(paymentAccountId);
  if (!costNum && !place) return false;

  const latest = await pool.query(
    `SELECT id, maintenance_date, cost, payment_account_id, workshop
     FROM vehicle_maintenance
     WHERE service_item_id = $1
     ORDER BY maintenance_date DESC NULLS LAST, id DESC
     LIMIT 1`,
    [serviceItemId]
  );
  if (!latest.rows[0]) return false;

  const row = latest.rows[0];
  const nextCost = costNum != null ? costNum : row.cost;
  const nextPlace = place != null ? place : row.workshop;
  const nextAccount = accountId != null ? accountId : row.payment_account_id;

  await pool.query(
    `UPDATE vehicle_maintenance
     SET cost = $1, workshop = $2, payment_account_id = $3, updated_at = CURRENT_TIMESTAMP
     WHERE id = $4`,
    [nextCost, nextPlace, nextAccount, row.id]
  );

  if (costNum) {
    const expenseResult = await pool.query(
      `SELECT id FROM expenses WHERE notes IS NOT NULL AND (
        notes::text LIKE '%"maintenance_id":' || $1 || ',%' OR
        notes::text LIKE '%"maintenance_id":' || $1 || '}%'
      )`,
      [String(row.id)]
    );
    if (expenseResult.rows[0]) {
      await pool.query('DELETE FROM expenses WHERE id = $1', [expenseResult.rows[0].id]);
    }
    await insertMaintenanceExpense({
      maintenanceId: row.id,
      vehicleId,
      maintenanceType: title,
      cost: nextCost,
      paymentAccountId: nextAccount,
      expenseDate: normalizeServiceDate(row.maintenance_date) || new Date().toISOString().slice(0, 10),
      workshop: nextPlace
    });
  }
  return true;
}

async function logOdometerReadingToHistory(vehicleId, km, dateStr) {
  const mileage = parseServiceKm(km);
  const recordedAt = normalizeServiceDate(dateStr) || new Date().toISOString().slice(0, 10);
  if (!vehicleId || mileage == null) return false;

  await pool.query(
    `INSERT INTO vehicle_maintenance (
      vehicle_id, maintenance_date, mileage, maintenance_type, notes
    ) VALUES ($1, $2, $3, $4, $5)`,
    [
      vehicleId,
      recordedAt,
      mileage,
      'Lectura odómetro',
      'Lectura al guardar km actual de la unidad'
    ]
  );
  return true;
}

function parseOptionalInt(value) {
  if (value == null || value === '') return null;
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : null;
}

const mapServiceItemRow = (row, effectiveKm) => {
  const isDays = String(row.schedule_basis || 'km').toLowerCase() === 'days';
  if (isDays) {
    const nextDueDate = resolveNextDueDate(row);
    const st = computeDaysServiceStatus(
      nextDueDate,
      row.warn_before_days,
      row.critical_before_days
    );
    const interval = computeDaysIntervalProgress(
      row.last_service_date,
      nextDueDate,
      row.interval_days
    );
    return {
      id: row.id,
      vehicle_id: row.vehicle_id,
      title: row.title,
      item_kind: row.item_kind,
      schedule_basis: 'days',
      interval_days: row.interval_days,
      warn_before_days: row.warn_before_days,
      critical_before_days: row.critical_before_days,
      next_due_date: nextDueDate,
      last_service_date: toDateOnly(row.last_service_date),
      notes: row.notes,
      is_active: row.is_active,
      status: st.status,
      days_remaining: st.daysRemaining,
      interval_progress_pct: interval.percent,
      interval_consumed_days: interval.consumedDays,
      interval_total_days: interval.totalDays,
      next_due_km: null,
      warn_before_km: null,
      critical_before_km: null,
      interval_km: null,
      last_service_km: row.last_service_km,
      km_remaining: null
    };
  }

  const st = computeKmServiceStatus(
    effectiveKm,
    row.next_due_km,
    row.warn_before_km,
    row.critical_before_km
  );
  const interval = computeIntervalProgress(
    effectiveKm,
    row.last_service_km,
    row.next_due_km,
    row.interval_km
  );
  const last = parseInt(row.last_service_km, 10);
  const next = parseInt(row.next_due_km, 10);
  const intervalN = parseInt(row.interval_km, 10);
  const nextMismatch =
    Number.isFinite(last) &&
    Number.isFinite(next) &&
    Number.isFinite(intervalN) &&
    next !== last + intervalN;

  return {
    id: row.id,
    vehicle_id: row.vehicle_id,
    title: row.title,
    item_kind: row.item_kind,
    schedule_basis: 'km',
    next_due_km: row.next_due_km,
    warn_before_km: row.warn_before_km,
    critical_before_km: row.critical_before_km,
    interval_km: row.interval_km,
    last_service_km: row.last_service_km,
    last_service_date: row.last_service_date,
    notes: row.notes,
    is_active: row.is_active,
    status: st.status,
    km_remaining: st.kmRemaining,
    interval_progress_pct: interval.percent,
    interval_consumed_km: interval.consumedKm,
    interval_total_km: interval.totalKm,
    next_due_mismatch: nextMismatch,
    expected_next_due_km:
      Number.isFinite(last) && Number.isFinite(intervalN) ? last + intervalN : null
  };
};

const getFleetOverview = async (req, res) => {
  try {
    await ensureServiceTimeColumns();
    const vehiclesResult = await pool.query(`
      SELECT id, vehicle_code, brand, model, license_plate, vin_number, motor, fuel_type, status,
             current_mileage, current_mileage_at
      FROM vehicles
      WHERE COALESCE(status, 'Active') ILIKE 'active'
      ORDER BY vehicle_code NULLS LAST, license_plate
    `);

    const itemRows = await ensureRearTireServiceItems(
      await queryRowsSafe(
      `SELECT * FROM vehicle_service_items
       WHERE is_active = TRUE
       ORDER BY vehicle_id, title`,
      [],
      'vehicle_service_items'
      )
    );

    const maintenanceRows = await queryRowsSafe(
      `SELECT m.*, v.vehicle_code
       FROM vehicle_maintenance m
       LEFT JOIN vehicles v ON m.vehicle_id = v.id
       ORDER BY m.maintenance_date DESC, m.id DESC
       LIMIT 500`,
      [],
      'vehicle_maintenance history'
    );

    const incidentRows = await queryRowsSafe(
      `SELECT r.*, v.vehicle_code, v.license_plate, v.brand, v.model
       FROM vehicle_incident_reports r
       LEFT JOIN vehicles v ON r.vehicle_id = v.id
       ORDER BY r.report_date DESC, r.id DESC
       LIMIT 500`,
      [],
      'vehicle_incident_reports'
    );

    const itemsByVehicle = new Map();
    for (const row of itemRows) {
      const list = itemsByVehicle.get(row.vehicle_id) || [];
      list.push(row);
      itemsByVehicle.set(row.vehicle_id, list);
    }

    const maintByVehicle = new Map();
    for (const row of maintenanceRows) {
      if (!row.vehicle_id) continue;
      const list = maintByVehicle.get(row.vehicle_id) || [];
      if (list.length < 5) list.push(row);
      maintByVehicle.set(row.vehicle_id, list);
    }

    const incidentsByVehicle = new Map();
    for (const row of incidentRows) {
      if (!row.vehicle_id) continue;
      const list = incidentsByVehicle.get(row.vehicle_id) || [];
      if (list.length < 5) list.push(row);
      incidentsByVehicle.set(row.vehicle_id, list);
    }

    const vehicles = vehiclesResult.rows.map((v) => {
      const rawItems = itemsByVehicle.get(v.id) || [];
      const recent = maintByVehicle.get(v.id) || [];
      const recentIncidents = incidentsByVehicle.get(v.id) || [];
      const mileage = resolveEffectiveMileage(v.current_mileage, rawItems, recent);
      const serviceItems = sortServiceItemsByPriority(
        rawItems.map((row) => mapServiceItemRow(row, mileage.effectiveKm))
      );
      const worst = serviceItems.reduce((acc, it) => {
        const rank = { unknown: 0, ok: 1, warning: 2, critical: 3, overdue: 4 };
        return rank[it.status] > rank[acc] ? it.status : acc;
      }, 'ok');

      return {
        ...v,
        effective_mileage: mileage.effectiveKm,
        mileage_stale: mileage.mileageStale,
        mileage_source: mileage.mileageSource,
        service_items: serviceItems,
        fleet_status: serviceItems.length ? worst : 'unknown',
        recent_maintenance: recent,
        recent_incident_reports: recentIncidents
      };
    });

    res.json({ success: true, data: { vehicles } });
  } catch (error) {
    console.error('Error fetching fleet overview:', error);
    res.status(500).json({ success: false, error: error.message });
  }
};

const updateVehicleMileage = async (req, res) => {
  try {
    const { vehicleId } = req.params;
    const { current_mileage, current_mileage_at } = req.body;
    const km = current_mileage != null && current_mileage !== '' ? parseInt(current_mileage, 10) : null;
    if (km != null && (!Number.isFinite(km) || km < 0)) {
      return res.status(400).json({ success: false, error: 'Kilometraje inválido' });
    }
    const dateVal =
      current_mileage_at && /^\d{4}-\d{2}-\d{2}$/.test(String(current_mileage_at).slice(0, 10))
        ? String(current_mileage_at).slice(0, 10)
        : new Date().toISOString().slice(0, 10);

    const prevRes = await pool.query(
      'SELECT current_mileage, current_mileage_at FROM vehicles WHERE id = $1',
      [vehicleId]
    );
    if (!prevRes.rows.length) {
      return res.status(404).json({ success: false, error: 'Vehículo no encontrado' });
    }
    const prev = prevRes.rows[0];
    const prevKm = parseServiceKm(prev.current_mileage);
    const prevDate = normalizeServiceDate(prev.current_mileage_at);

    const result = await pool.query(
      `UPDATE vehicles SET
         current_mileage = $1,
         current_mileage_at = $2,
         updated_at = CURRENT_TIMESTAMP
       WHERE id = $3
       RETURNING *`,
      [km, km != null ? dateVal : null, vehicleId]
    );

    let historyLogged = false;
    if (
      km != null &&
      (prevKm !== km || prevDate !== dateVal)
    ) {
      historyLogged = await logOdometerReadingToHistory(vehicleId, km, dateVal);
    }

    res.json({ success: true, data: result.rows[0], history_logged: historyLogged });
  } catch (error) {
    console.error('Error updating vehicle mileage:', error);
    res.status(500).json({ success: false, error: error.message });
  }
};

const createServiceItem = async (req, res) => {
  try {
    await ensureServiceTimeColumns();
    const {
      vehicle_id,
      title,
      item_kind,
      schedule_basis,
      next_due_km,
      warn_before_km,
      critical_before_km,
      interval_km,
      interval_days,
      warn_before_days,
      critical_before_days,
      next_due_date,
      last_service_km,
      last_service_date,
      notes,
      cost,
      workshop,
      payment_account_id
    } = req.body;

    const isDays = String(schedule_basis || 'km').toLowerCase() === 'days';
    const intervalDays = parseOptionalInt(interval_days);
    const dueDate = isDays
      ? resolveNextDueDate({
          last_service_date,
          interval_days: intervalDays,
          next_due_date
        })
      : null;
    if (isDays && (!intervalDays || intervalDays <= 0)) {
      return res.status(400).json({ success: false, error: 'Indica el intervalo en días' });
    }
    if (isDays && !dueDate) {
      return res.status(400).json({
        success: false,
        error: 'Indica la fecha del último servicio para calcular el próximo'
      });
    }

    const result = await pool.query(
      `INSERT INTO vehicle_service_items (
        vehicle_id, title, item_kind, schedule_basis,
        next_due_km, warn_before_km, critical_before_km, interval_km,
        interval_days, warn_before_days, critical_before_days, next_due_date,
        last_service_km, last_service_date, notes
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
      RETURNING *`,
      [
        vehicle_id,
        title,
        item_kind || 'custom',
        isDays ? 'days' : 'km',
        isDays ? null : next_due_km ?? null,
        isDays ? null : warn_before_km ?? 5000,
        isDays ? null : critical_before_km ?? 2000,
        isDays ? null : interval_km ?? null,
        isDays ? intervalDays : null,
        isDays ? parseOptionalInt(warn_before_days) ?? 14 : null,
        isDays ? parseOptionalInt(critical_before_days) ?? 7 : null,
        dueDate,
        isDays ? null : last_service_km ?? null,
        last_service_date || null,
        notes || null
      ]
    );
    const row = result.rows[0];
    if (last_service_km) {
      await bumpVehicleMileageIfHigher(vehicle_id, last_service_km, last_service_date);
    }
    let historyLogged = false;
    if (hasLastServiceEvent(last_service_km, last_service_date)) {
      historyLogged = await logServiceItemToMaintenanceHistory({
        vehicleId: vehicle_id,
        serviceItemId: row.id,
        title: row.title,
        lastServiceKm: last_service_km,
        lastServiceDate: last_service_date,
        nextDueKm: row.next_due_km,
        intervalKm: row.interval_km,
        notes,
        cost,
        workshop,
        paymentAccountId: payment_account_id
      });
    }
    res.status(201).json({ success: true, data: row, history_logged: historyLogged });
  } catch (error) {
    console.error('Error creating service item:', error);
    res.status(500).json({ success: false, error: error.message });
  }
};

const updateServiceItem = async (req, res) => {
  try {
    await ensureServiceTimeColumns();
    const { id } = req.params;
    const prevRes = await pool.query('SELECT * FROM vehicle_service_items WHERE id = $1', [id]);
    if (!prevRes.rows.length) {
      return res.status(404).json({ success: false, error: 'Servicio no encontrado' });
    }
    const prev = prevRes.rows[0];

    const {
      title,
      item_kind,
      schedule_basis,
      next_due_km,
      warn_before_km,
      critical_before_km,
      interval_km,
      interval_days,
      warn_before_days,
      critical_before_days,
      next_due_date,
      last_service_km,
      last_service_date,
      notes,
      is_active,
      cost,
      workshop,
      payment_account_id
    } = req.body;

    const isDays = String(schedule_basis || prev.schedule_basis || 'km').toLowerCase() === 'days';
    const intervalDays = parseOptionalInt(interval_days);
    const dueDate = isDays
      ? resolveNextDueDate({
          last_service_date,
          interval_days: intervalDays,
          next_due_date
        })
      : null;
    if (isDays && (!intervalDays || intervalDays <= 0)) {
      return res.status(400).json({ success: false, error: 'Indica el intervalo en días' });
    }
    if (isDays && !dueDate) {
      return res.status(400).json({
        success: false,
        error: 'Indica la fecha del último servicio para calcular el próximo'
      });
    }

    const result = await pool.query(
      `UPDATE vehicle_service_items SET
        title = COALESCE($1, title),
        item_kind = COALESCE($2, item_kind),
        schedule_basis = $3,
        next_due_km = $4,
        warn_before_km = $5,
        critical_before_km = $6,
        interval_km = $7,
        interval_days = $8,
        warn_before_days = $9,
        critical_before_days = $10,
        next_due_date = $11,
        last_service_km = $12,
        last_service_date = $13,
        notes = $14,
        is_active = COALESCE($15, is_active),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $16
      RETURNING *`,
      [
        title,
        item_kind,
        isDays ? 'days' : 'km',
        isDays ? null : next_due_km ?? null,
        isDays ? null : warn_before_km ?? 5000,
        isDays ? null : critical_before_km ?? 2000,
        isDays ? null : interval_km ?? null,
        isDays ? intervalDays : null,
        isDays ? parseOptionalInt(warn_before_days) ?? 14 : null,
        isDays ? parseOptionalInt(critical_before_days) ?? 7 : null,
        dueDate,
        isDays ? null : last_service_km ?? null,
        last_service_date || null,
        notes,
        is_active,
        id
      ]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Servicio no encontrado' });
    }
    const row = result.rows[0];
    if (last_service_km) {
      await bumpVehicleMileageIfHigher(row.vehicle_id, last_service_km, last_service_date);
    }

    const nextSnapshot = {
      last_service_km: last_service_km ?? null,
      last_service_date: last_service_date || null
    };
    let historyLogged = false;
    if (
      lastServiceEventChanged(prev, nextSnapshot) &&
      hasLastServiceEvent(last_service_km, last_service_date)
    ) {
      historyLogged = await logServiceItemToMaintenanceHistory({
        vehicleId: row.vehicle_id,
        serviceItemId: row.id,
        title: row.title,
        lastServiceKm: last_service_km,
        lastServiceDate: last_service_date,
        nextDueKm: row.next_due_km,
        intervalKm: row.interval_km,
        notes,
        cost,
        workshop,
        paymentAccountId: payment_account_id
      });
    } else if (parseServiceCost(cost) || (workshop && String(workshop).trim())) {
      historyLogged = await attachCostToLatestServiceHistory({
        serviceItemId: row.id,
        vehicleId: row.vehicle_id,
        title: row.title,
        cost,
        workshop,
        paymentAccountId: payment_account_id
      });
    }

    res.json({ success: true, data: row, history_logged: historyLogged });
  } catch (error) {
    console.error('Error updating service item:', error);
    res.status(500).json({ success: false, error: error.message });
  }
};

const deleteServiceItem = async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      'UPDATE vehicle_service_items SET is_active = FALSE, updated_at = CURRENT_TIMESTAMP WHERE id = $1 RETURNING *',
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Servicio no encontrado' });
    }
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    console.error('Error deleting service item:', error);
    res.status(500).json({ success: false, error: error.message });
  }
};

const getIncidentReports = async (req, res) => {
  try {
    const rows = await queryRowsSafe(
      `SELECT r.*, v.vehicle_code, v.license_plate, v.brand, v.model,
        COALESCE(v.vehicle_code, v.license_plate, 'N/A') AS vehicle_label
       FROM vehicle_incident_reports r
       LEFT JOIN vehicles v ON r.vehicle_id = v.id
       ORDER BY r.report_date DESC, r.id DESC`,
      [],
      'vehicle_incident_reports list'
    );
    res.json({ success: true, data: rows });
  } catch (error) {
    console.error('Error fetching incident reports:', error);
    res.status(500).json({ success: false, error: error.message });
  }
};

const createIncidentReport = async (req, res) => {
  try {
    const {
      vehicle_id,
      report_date,
      reported_by,
      report_type,
      title,
      description,
      severity,
      mileage,
      status,
      resolution_notes
    } = req.body;

    if (!vehicle_id || !report_date || !reported_by?.trim() || !title?.trim()) {
      return res.status(400).json({
        success: false,
        error: 'Unidad, fecha, quien reporta y título son obligatorios'
      });
    }

    const km =
      mileage != null && mileage !== '' && Number.isFinite(parseInt(mileage, 10))
        ? parseInt(mileage, 10)
        : null;

    const result = await pool.query(
      `INSERT INTO vehicle_incident_reports (
        vehicle_id, report_date, reported_by, report_type, title, description,
        severity, mileage, status, resolution_notes
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      RETURNING *`,
      [
        vehicle_id,
        report_date,
        String(reported_by).trim(),
        report_type || 'other',
        String(title).trim(),
        description || null,
        severity || 'moderate',
        km,
        status || 'open',
        resolution_notes || null
      ]
    );

    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error) {
    console.error('Error creating incident report:', error);
    const msg = String(error.message || '');
    if (msg.includes('vehicle_incident_reports') && msg.includes('does not exist')) {
      return res.status(503).json({
        success: false,
        error: 'Ejecuta la migración add_vehicle_incident_reports.sql en la base de datos'
      });
    }
    res.status(500).json({ success: false, error: error.message });
  }
};

const updateIncidentReport = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      vehicle_id,
      report_date,
      reported_by,
      report_type,
      title,
      description,
      severity,
      mileage,
      status,
      resolution_notes
    } = req.body;

    const km =
      mileage != null && mileage !== '' && Number.isFinite(parseInt(mileage, 10))
        ? parseInt(mileage, 10)
        : null;

    const result = await pool.query(
      `UPDATE vehicle_incident_reports SET
        vehicle_id = COALESCE($1, vehicle_id),
        report_date = COALESCE($2, report_date),
        reported_by = COALESCE($3, reported_by),
        report_type = COALESCE($4, report_type),
        title = COALESCE($5, title),
        description = $6,
        severity = COALESCE($7, severity),
        mileage = $8,
        status = COALESCE($9, status),
        resolution_notes = $10,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $11
      RETURNING *`,
      [
        vehicle_id,
        report_date,
        reported_by ? String(reported_by).trim() : null,
        report_type,
        title ? String(title).trim() : null,
        description || null,
        severity,
        km,
        status,
        resolution_notes || null,
        id
      ]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Reporte no encontrado' });
    }

    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    console.error('Error updating incident report:', error);
    res.status(500).json({ success: false, error: error.message });
  }
};

const deleteIncidentReport = async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      'DELETE FROM vehicle_incident_reports WHERE id = $1 RETURNING *',
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Reporte no encontrado' });
    }
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    console.error('Error deleting incident report:', error);
    res.status(500).json({ success: false, error: error.message });
  }
};

module.exports = {
  getFleetOverview,
  updateVehicleMileage,
  createServiceItem,
  updateServiceItem,
  deleteServiceItem,
  getIncidentReports,
  createIncidentReport,
  updateIncidentReport,
  deleteIncidentReport,
  mapServiceItemRow
};
