const pool = require('../config/db');
const { parseFlexibleDate } = require('./botContractParse');

const TZ = 'America/Mexico_City';
const TG_LIMIT = 3500;

function mdSafe(text) {
  return String(text || '').replace(/[*_`\[]/g, '');
}

function todayYmd() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

function addDaysYmd(ymd, days) {
  const [y, m, d] = String(ymd).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + Number(days)));
  return dt.toISOString().slice(0, 10);
}

function weekdayMon0(ymd) {
  const [y, m, d] = String(ymd).split('-').map(Number);
  const js = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return js === 0 ? 6 : js - 1;
}

function mondayOfWeek(ymd) {
  return addDaysYmd(ymd, -weekdayMon0(ymd));
}

function payrollWeekRange(today = todayYmd()) {
  const thisMonday = mondayOfWeek(today);
  return {
    start: addDaysYmd(thisMonday, -7),
    end: addDaysYmd(thisMonday, -1)
  };
}

function currentWeekRange(today = todayYmd()) {
  return {
    start: mondayOfWeek(today),
    end: today
  };
}

function nextFiveDaysRange(today = todayYmd()) {
  return {
    start: today,
    end: addDaysYmd(today, 4)
  };
}

function formatDayLabel(ymd) {
  const [y, m, d] = String(ymd).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12));
  return dt.toLocaleDateString('es-MX', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC'
  });
}

function formatRangeLabel(start, end) {
  if (start === end) return formatDayLabel(start);
  return `${formatDayLabel(start)} → ${formatDayLabel(end)}`;
}

function ymdFromDb(value) {
  if (!value) return '';
  if (value instanceof Date) {
    const y = value.getUTCFullYear();
    const m = String(value.getUTCMonth() + 1).padStart(2, '0');
    const d = String(value.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return String(value).slice(0, 10);
}

function parseNotes(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw));
  } catch {
    return {};
  }
}

function parseDateRangeText(raw, today = todayYmd()) {
  const text = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^del\s+/, '')
    .replace(/\s+/g, ' ');
  if (!text) return { ok: false, error: 'Escribe un rango. Ejemplo: 28/12 al 05/01' };

  const year = today.slice(0, 4);
  const withYear = (part) => {
    const p = String(part || '').trim();
    if (/^\d{1,2}[\/\-.]\d{1,2}$/.test(p)) return `${p}/${year}`;
    return p;
  };

  const m = text.match(
    /^(\d{1,2}[\/\-.]\d{1,2}(?:[\/\-.]\d{4})?|\d{4}-\d{2}-\d{2})\s*(?:al|a|-|–|—)\s*(\d{1,2}[\/\-.]\d{1,2}(?:[\/\-.]\d{4})?|\d{4}-\d{2}-\d{2})$/
  );
  if (!m) {
    return { ok: false, error: 'No entendí el rango. Ejemplo: 28/12 al 05/01' };
  }

  let start = parseFlexibleDate(withYear(m[1]));
  let end = parseFlexibleDate(withYear(m[2]));
  if (!start || !end) {
    return { ok: false, error: 'Fecha inválida. Usa día/mes, por ejemplo 28/12 al 05/01' };
  }
  if (end < start) {
    const endYear = String(parseInt(end.slice(0, 4), 10) + 1);
    end = `${endYear}${end.slice(4)}`;
  }
  if (end < start) {
    return { ok: false, error: 'La fecha final debe ser igual o posterior a la inicial.' };
  }
  return { ok: true, start, end };
}

function chunkMessages(lines) {
  const chunks = [];
  let current = '';
  for (const line of lines) {
    const next = current ? `${current}\n${line}` : line;
    if (next.length > TG_LIMIT && current) {
      chunks.push(current);
      current = line;
    } else {
      current = next;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function tripKeyboard(start, end) {
  return {
    inline_keyboard: [
      [
        { text: 'Ver 5 días más', callback_data: `agenda_more_${end}` },
        { text: 'Elegir rango', callback_data: 'agenda_range' }
      ]
    ]
  };
}

function driversMenuKeyboard() {
  return {
    inline_keyboard: [
      [{ text: 'Nómina semana pasada', callback_data: 'drivers_payroll' }],
      [{ text: 'Carga de esta semana', callback_data: 'drivers_week' }],
      [{ text: 'Elegir rango', callback_data: 'drivers_range' }]
    ]
  };
}

async function loadAssignmentsByContract(contractIds) {
  const map = new Map();
  if (!contractIds.length) return map;
  const res = await pool.query(
    `SELECT a.contract_id, d.name AS driver_name, v.vehicle_code, v.license_plate
     FROM assignments a
     LEFT JOIN drivers d ON d.id = a.driver_id
     LEFT JOIN vehicles v ON v.id = a.vehicle_id
     WHERE a.contract_id = ANY($1::int[])
     ORDER BY a.id ASC`,
    [contractIds]
  );
  for (const row of res.rows) {
    if (!map.has(row.contract_id)) map.set(row.contract_id, []);
    map.get(row.contract_id).push(row);
  }
  return map;
}

async function formatTripsRange(start, end) {
  const result = await pool.query(
    `SELECT c.id, c.contract_number, c.start_date, c.end_date, c.origin, c.destination,
            c.status, c.notes, c.vehicle_name, cl.name AS client_name
     FROM contracts c
     LEFT JOIN clients cl ON cl.id = c.client_id
     WHERE COALESCE(c.status, '') <> 'Cancelado'
       AND c.start_date::date <= $2::date
       AND COALESCE(c.end_date, c.start_date)::date >= $1::date
     ORDER BY c.start_date ASC, c.contract_number ASC`,
    [start, end]
  );

  const assignments = await loadAssignmentsByContract(result.rows.map((r) => r.id));
  const lines = [
    `🚌 *Viajes ${mdSafe(formatRangeLabel(start, end))}*`,
    `${result.rows.length} servicio${result.rows.length === 1 ? '' : 's'}`,
    ''
  ];

  if (!result.rows.length) {
    lines.push('No hay viajes agendados en este rango.');
  } else {
    let lastDay = '';
    for (const row of result.rows) {
      const startDay = ymdFromDb(row.start_date);
      const endDay = ymdFromDb(row.end_date) || startDay;
      const visibleDay = startDay < start ? start : startDay;
      if (visibleDay !== lastDay) {
        if (lastDay) lines.push('');
        lines.push(`*${mdSafe(formatDayLabel(visibleDay))}*`);
        lastDay = visibleDay;
      }
      const notes = parseNotes(row.notes);
      const time = notes.departureTime ? ` ${mdSafe(notes.departureTime)}` : '';
      const asg = assignments.get(row.id) || [];
      const drivers = [...new Set(asg.map((a) => a.driver_name).filter(Boolean))];
      const units = [
        ...new Set(
          asg
            .map((a) => a.vehicle_code || a.license_plate)
            .filter(Boolean)
        )
      ];
      if (!units.length && row.vehicle_name) units.push(row.vehicle_name);
      lines.push(
        `• *${mdSafe(row.contract_number || 'Sin folio')}*${time} · ${mdSafe(row.client_name || 'Sin cliente')}`
      );
      lines.push(`  ${mdSafe(row.origin || '—')} → ${mdSafe(row.destination || '—')}`);
      if (startDay < start) {
        lines.push(`  Desde ${mdSafe(formatDayLabel(startDay))}`);
      }
      if (endDay && endDay !== startDay) {
        lines.push(`  Hasta ${mdSafe(formatDayLabel(endDay))}`);
      }
      lines.push(
        `  Chofer: ${drivers.length ? mdSafe(drivers.join(', ')) : 'Sin asignar'} · Unidad: ${
          units.length ? mdSafe(units.join(', ')) : '—'
        }`
      );
    }
  }

  return {
    replies: chunkMessages(lines),
    replyMarkup: tripKeyboard(start, end),
    start,
    end
  };
}

async function formatDriversRange(start, end, title) {
  const result = await pool.query(
    `SELECT
       a.driver_id,
       d.name AS driver_name,
       COALESCE(a.driving_date, c.start_date)::date AS service_date,
       c.contract_number,
       c.origin,
       c.destination,
       cl.name AS client_name,
       v.vehicle_code,
       v.license_plate
     FROM assignments a
     INNER JOIN drivers d ON d.id = a.driver_id
     INNER JOIN contracts c ON c.id = a.contract_id
     LEFT JOIN clients cl ON cl.id = c.client_id
     LEFT JOIN vehicles v ON v.id = a.vehicle_id
     WHERE a.driver_id IS NOT NULL
       AND COALESCE(c.status, '') <> 'Cancelado'
       AND COALESCE(a.driving_date, c.start_date)::date >= $1::date
       AND COALESCE(a.driving_date, c.start_date)::date <= $2::date
     ORDER BY d.name ASC, COALESCE(a.driving_date, c.start_date) ASC, c.contract_number ASC`,
    [start, end]
  );

  const byDriver = new Map();
  for (const row of result.rows) {
    if (!byDriver.has(row.driver_id)) {
      byDriver.set(row.driver_id, {
        name: row.driver_name,
        services: []
      });
    }
    byDriver.get(row.driver_id).services.push(row);
  }

  const lines = [
    `👷 *${mdSafe(title)}*`,
    `${mdSafe(formatRangeLabel(start, end))}`,
    `${result.rows.length} servicio${result.rows.length === 1 ? '' : 's'} · ${byDriver.size} chofer${
      byDriver.size === 1 ? '' : 'es'
    }`,
    ''
  ];

  if (!byDriver.size) {
    lines.push('No hay servicios asignados en este rango.');
  } else {
    for (const driver of byDriver.values()) {
      lines.push(`*${mdSafe(driver.name || 'Chofer')}* · ${driver.services.length}`);
      for (const svc of driver.services) {
        const day = ymdFromDb(svc.service_date);
        const unit = svc.vehicle_code || svc.license_plate || '—';
        lines.push(
          `• ${mdSafe(formatDayLabel(day))} · ${mdSafe(svc.contract_number || 'Sin folio')} · ${mdSafe(
            svc.client_name || 'Sin cliente'
          )}`
        );
        lines.push(
          `  ${mdSafe(svc.origin || '—')} → ${mdSafe(svc.destination || '—')} · ${mdSafe(unit)}`
        );
      }
      lines.push('');
    }
  }

  return {
    replies: chunkMessages(lines),
    replyMarkup: driversMenuKeyboard()
  };
}

module.exports = {
  todayYmd,
  addDaysYmd,
  nextFiveDaysRange,
  payrollWeekRange,
  currentWeekRange,
  parseDateRangeText,
  formatTripsRange,
  formatDriversRange,
  tripKeyboard,
  driversMenuKeyboard
};
