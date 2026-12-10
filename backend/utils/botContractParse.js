/** Genera folio tipo panel: yymmddHHmm */
function generateContractNumber(date = new Date()) {
  const y = String(date.getFullYear()).slice(-2);
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const h = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${y}${m}${d}${h}${min}`;
}

/** DD/MM/YYYY | YYYY-MM-DD | DD-MM-YYYY → YYYY-MM-DD (día/mes/año). */
function parseFlexibleDate(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [, y, mo, d] = s.match(/^(\d{4})-(\d{2})-(\d{2})$/) || [];
    const month = parseInt(mo, 10);
    const day = parseInt(d, 10);
    if (!y || month < 1 || month > 12 || day < 1 || day > 31) return null;
    return s;
  }
  const m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if (!m) return null;
  const day = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${m[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parseMoney(raw) {
  if (raw == null || raw === '') return null;
  const n = parseFloat(String(raw).replace(/[$,\s]/g, '').replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

const IVA_RATE = 0.16;

/** Subtotal + IVA 16% (igual que el panel). */
function calcIvaFromSubtotal(subtotal) {
  const base = Math.round((parseFloat(subtotal) || 0) * 100) / 100;
  const iva = Math.round(base * IVA_RATE * 100) / 100;
  const grandTotal = Math.round((base + iva) * 100) / 100;
  return { subtotal: base, iva, grandTotal };
}

/**
 * Precio ya incluye IVA → guardar subtotal = gross / 1.16
 * (misma lógica que splitSubtotalFromGrossTotal del frontend).
 */
function splitSubtotalFromGrossTotal(grossTotal) {
  const gross = Math.round((parseFloat(grossTotal) || 0) * 100) / 100;
  if (gross <= 0) return { subtotal: 0, iva: 0, grandTotal: 0 };
  const subtotal = Math.round((gross / (1 + IVA_RATE)) * 100) / 100;
  const iva = Math.round((gross - subtotal) * 100) / 100;
  return { subtotal, iva, grandTotal: gross };
}

/**
 * Resuelve qué guardar en total_amount según modo IVA del bot.
 * @param {'add'|'includes'|'none'} mode
 * @returns {{ total_amount, include_iva, iva_price_includes_tax, subtotal, iva, grandTotal, iva_mode }}
 */
function resolvePriceWithIva(rawAmount, mode) {
  const amount = Math.round((parseFloat(rawAmount) || 0) * 100) / 100;
  if (mode === 'includes') {
    const split = splitSubtotalFromGrossTotal(amount);
    return {
      total_amount: split.subtotal,
      include_iva: true,
      iva_price_includes_tax: true,
      subtotal: split.subtotal,
      iva: split.iva,
      grandTotal: split.grandTotal,
      iva_mode: 'includes'
    };
  }
  if (mode === 'add') {
    const calc = calcIvaFromSubtotal(amount);
    return {
      total_amount: calc.subtotal,
      include_iva: true,
      iva_price_includes_tax: false,
      subtotal: calc.subtotal,
      iva: calc.iva,
      grandTotal: calc.grandTotal,
      iva_mode: 'add'
    };
  }
  return {
    total_amount: amount,
    include_iva: false,
    iva_price_includes_tax: false,
    subtotal: amount,
    iva: 0,
    grandTotal: amount,
    iva_mode: 'none'
  };
}

/** Normaliza hora a HH:MM (acepta 8:00, 08:00, 8.00). */
function parseClock(raw) {
  const s = String(raw || '').trim().replace('.', ':');
  const m = s.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/**
 * Fecha + hora en un solo texto.
 * Ej: "15/12/2026 08:00", "hoy 9:30", "15/12/2026 8:00"
 * @returns {{ date: string, time: string }|null} date=YYYY-MM-DD, time=HH:MM
 */
function parseDateTime(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;

  const todayLocalYmd = () => {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };

  // hoy 8:00 / hoy 08:00
  const hoy = s.match(/^hoy\s+(\d{1,2}[:.]\d{2})$/i);
  if (hoy) {
    const time = parseClock(hoy[1]);
    if (!time) return null;
    return { date: todayLocalYmd(), time };
  }

  // 15/12/2026 8:00
  const m = s.match(
    /^(\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{4}|\d{4}-\d{2}-\d{2})\s+(\d{1,2}[:.]\d{2})$/
  );
  if (!m) return null;
  const date = parseFlexibleDate(m[1]);
  const time = parseClock(m[2]);
  if (!date || !time) return null;
  return { date, time };
}

function isAffirmative(text) {
  const t = String(text || '')
    .trim()
    .toLowerCase();
  return ['si', 'sí', 's', 'yes', 'y', 'traslado'].includes(t);
}

function isNegative(text) {
  const t = String(text || '')
    .trim()
    .toLowerCase();
  return ['no', 'n', 'negativo', 'tour'].includes(t);
}

/**
 * Parsea mensaje tipo:
 * contrato
 * fecha 12/12/2026
 * origen GDL
 * destino Tequila
 * precio 8500
 * anticipo 2000
 * cliente Juan Pérez
 */
function parseContractMessage(text) {
  const raw = String(text || '').trim();
  const lower = raw.toLowerCase();
  if (!lower.startsWith('contrato') && !lower.startsWith('/contrato')) {
    return { ok: false, error: 'El mensaje debe empezar con "contrato"' };
  }

  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const fields = {};

  for (const line of lines) {
    const m = line.match(
      /^(fecha|origen|destino|precio|anticipo|cliente|telefono|tel|notas|hora)\s*[:\-]?\s*(.+)$/i
    );
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === 'telefono' || key === 'tel') fields.phone = value;
    else if (key === 'hora') fields.time = value;
    else fields[key] = value;
  }

  // Una sola línea: contrato origen→destino precio ...
  if (!fields.origen && !fields.destino) {
    const inline = raw.replace(/^\/?contrato\s*/i, '');
    const arrow = inline.match(/(.+?)\s*(?:→|->|a)\s+(.+?)(?:\s+\$?\d|$)/i);
    if (arrow) {
      fields.origen = fields.origen || arrow[1].trim();
      fields.destino = fields.destino || arrow[2].trim();
    }
  }

  const startDate = parseFlexibleDate(fields.fecha) || new Date().toISOString().slice(0, 10);
  const price = parseMoney(fields.precio);
  const anticipo = parseMoney(fields.anticipo);

  if (!fields.origen || !fields.destino) {
    return {
      ok: false,
      error: 'Faltan origen y destino. Ejemplo:\ncontrato\nfecha 12/12/2026\norigen GDL\ndestino Tequila\nprecio 8500'
    };
  }
  if (price == null || price < 0) {
    return { ok: false, error: 'Indica el precio, ej: precio 8500' };
  }

  return {
    ok: true,
    data: {
      start_date: startDate,
      end_date: startDate,
      origin: fields.origen,
      destination: fields.destino,
      total_amount: price,
      anticipo: anticipo != null && anticipo > 0 ? anticipo : null,
      client_name: fields.cliente || null,
      contact_phone: fields.phone || null,
      service_time: fields.time || null,
      notes_text: fields.notas || null
    }
  };
}

function helpText() {
  return [
    '🚌 *RK Bot*',
    '',
    'Para crear un contrato, escribe:',
    '*/contrato*',
    '',
    'El bot te pregunta:',
    '• Fecha y hora ida (`15/12/2026 08:00`)',
    '• Origen / destino',
    '• ¿Traslado? → si solo ida; si no, fecha+hora regreso',
    '• Calendario (ida/regreso): `1` un evento o `2` dos eventos',
    '• Itinerario',
    '• Pasajeros → unidad',
    '• Precio → IVA (`1` sumar / `2` ya incluido / `3` sin IVA)',
    '• Anticipo / cliente',
    '',
    'Comandos: /contrato  /cancelar  /ayuda'
  ].join('\n');
}

module.exports = {
  generateContractNumber,
  parseFlexibleDate,
  parseMoney,
  parseClock,
  parseDateTime,
  isAffirmative,
  isNegative,
  parseContractMessage,
  helpText,
  IVA_RATE,
  calcIvaFromSubtotal,
  splitSubtotalFromGrossTotal,
  resolvePriceWithIva
};
