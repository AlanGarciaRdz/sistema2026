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

/**
 * Bloque 1 servicio = 1 contrato.
 * Empieza con: infocontratobloque | /infocontratobloque | servicio
 *
 * Ejemplo:
 * infocontratobloque
 * fecha 13/12/2026 14:23
 * origen Aeropuerto GDL
 * destino Hilton Midtown
 * traslado si
 * pasajeros 1
 * unidad Suburban
 * vuelo AM793
 * pasajero Hector Echeverria
 * cliente NAD Global
 * precio 0
 * iva 3
 * itinerario Vuelo AM793 · Hector Echeverria
 */
function parseInfoContratoBloque(text) {
  const raw = String(text || '').trim();
  const lower = raw.toLowerCase();
  const startsOk =
    lower.startsWith('infocontratobloque') ||
    lower.startsWith('/infocontratobloque') ||
    lower.startsWith('servicio') ||
    lower.startsWith('/servicio');
  if (!startsOk) {
    return { ok: false, error: 'El mensaje debe empezar con "infocontratobloque" o "servicio"' };
  }

  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const fields = {};
  const keyRe =
    /^(fecha|origen|destino|traslado|pasajeros|unidad|vuelo|pasajero|pasajeros_nombres|cliente|precio|iva|anticipo|itinerario|calendario|telefono|tel|notas|regreso)\s*[:\-]?\s*(.+)$/i;

  for (const line of lines) {
    if (/^\/?(infocontratobloque|servicio)\s*$/i.test(line)) continue;
    const m = line.match(keyRe);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === 'telefono' || key === 'tel') fields.phone = value;
    else if (key === 'pasajeros_nombres') fields.pasajero = value;
    else fields[key] = value;
  }

  if (!fields.origen || !fields.destino) {
    return {
      ok: false,
      error:
        'Faltan origen y destino.\nUsa /infocontratobloque para ver el formato.'
    };
  }

  const dt = parseDateTime(fields.fecha);
  if (!dt) {
    return {
      ok: false,
      error: 'fecha inválida. Usa: `fecha 13/12/2026 14:23` (dd/mm/aaaa HH:MM)'
    };
  }

  const price = parseMoney(fields.precio != null ? fields.precio : '0');
  if (price == null || price < 0) {
    return { ok: false, error: 'precio inválido (número, ej: 0 o 8500)' };
  }

  const anticipo = parseMoney(fields.anticipo);
  let passengerCount = null;
  if (fields.pasajeros != null) {
    const n = parseInt(String(fields.pasajeros).replace(/[^\d]/g, ''), 10);
    if (Number.isFinite(n) && n > 0) passengerCount = n;
  }

  const isTraslado =
    fields.traslado == null ||
    fields.traslado === '' ||
    isAffirmative(fields.traslado);

  let returnDate = dt.date;
  let returnTime = null;
  if (!isTraslado) {
    if (fields.regreso) {
      const rt = parseDateTime(fields.regreso);
      if (!rt) {
        return {
          ok: false,
          error: 'regreso inválido. Usa: `regreso 14/12/2026 18:00`'
        };
      }
      returnDate = rt.date;
      returnTime = rt.time;
    } else {
      returnDate = dt.date;
      returnTime = null;
    }
  }

  // iva: 1 = sumar, 2 = ya incluye, 3/no = sin IVA
  const ivaRaw = String(fields.iva || '3').trim().toLowerCase();
  let ivaMode = 'none';
  if (['1', '+', 'sumar', 'add', '+iva'].includes(ivaRaw)) ivaMode = 'add';
  else if (['2', 'incluye', 'incluido', 'includes', 'ya'].includes(ivaRaw)) {
    ivaMode = 'includes';
  } else if (['3', 'no', 'sin', '0', 'none'].includes(ivaRaw)) ivaMode = 'none';
  else if (/^1/.test(ivaRaw)) ivaMode = 'add';
  else if (/^2/.test(ivaRaw)) ivaMode = 'includes';

  let calendarEventMode = isTraslado ? 'departure' : 'dual';
  if (fields.calendario) {
    const c = String(fields.calendario).trim().toLowerCase();
    if (c === '1' || c === 'blocked' || c.startsWith('un')) calendarEventMode = 'blocked';
    else if (c === '2' || c === 'dual' || c.startsWith('dos')) calendarEventMode = 'dual';
  }

  const unitType = fields.unidad ? String(fields.unidad).trim() : null;
  const vuelo = fields.vuelo ? String(fields.vuelo).trim() : null;
  const pasajero = fields.pasajero ? String(fields.pasajero).trim() : null;

  let itinerary = fields.itinerario ? String(fields.itinerario).trim() : null;
  if (!itinerary) {
    itinerary = [vuelo ? `Vuelo ${vuelo}` : null, pasajero, unitType]
      .filter(Boolean)
      .join(' · ') || null;
  }

  const notesParts = [
    fields.notas || null,
    vuelo ? `vuelo:${vuelo}` : null,
    pasajero ? `pax:${pasajero}` : null,
    'Creado desde infocontratobloque'
  ].filter(Boolean);

  return {
    ok: true,
    data: {
      start_date: dt.date,
      end_date: returnDate,
      departure_time: dt.time,
      return_time: returnTime,
      origin: fields.origen.trim(),
      destination: fields.destino.trim(),
      is_traslado: isTraslado,
      passenger_count: passengerCount,
      unitType: unitType || null,
      itinerary,
      total_amount: price,
      price_raw: price,
      iva_mode: ivaMode,
      anticipo: anticipo != null && anticipo > 0 ? anticipo : null,
      client_name: fields.cliente || null,
      contact_phone: fields.phone || null,
      contact_name: pasajero || fields.cliente || null,
      notes_text: notesParts.join(' | '),
      calendar_event_mode: calendarEventMode,
      source_block: 'infocontratobloque'
    }
  };
}

function infoContratoBloqueHelp() {
  return [
    '📋 *infocontratobloque*',
    '',
    'Pega *1 bloque = 1 contrato*. Empieza con infocontratobloque o servicio.',
    '',
    'Ejemplo:',
    'infocontratobloque',
    'fecha 13/12/2026 14:23',
    'origen Aeropuerto GDL',
    'destino Hilton Midtown',
    'traslado si',
    'pasajeros 1',
    'unidad Suburban',
    'vuelo AM793',
    'pasajero Hector Echeverria',
    'cliente NAD Global',
    'precio 0',
    'iva 3',
    'itinerario Vuelo AM793 · Hector Echeverria',
    '',
    'iva: 1 = +IVA · 2 = ya incluye · 3 = sin IVA',
    'Si no es traslado: agrega regreso 14/12/2026 18:00',
    '',
    'Para el prompt de otra IA escribe: /promptbloque'
  ].join('\n');
}

/** Prompt listo para copiar a otra IA + ejemplo de bloque. */
function infoContratoBloquePrompt() {
  return [
    'PROMPT PARA OTRA IA (copia todo desde la siguiente línea)',
    '',
    'Convierte el texto del cliente en bloques independientes.',
    'Un traslado = un bloque. Si hay 2 vuelos u horas distintas, genera 2 bloques.',
    '',
    'Cada bloque debe empezar exactamente con la palabra infocontratobloque',
    'y usar SOLO estas claves, una por línea, en este orden cuando apliquen:',
    '',
    'infocontratobloque',
    'fecha dd/mm/aaaa HH:MM',
    'origen ...',
    'destino ...',
    'traslado si',
    'pasajeros N',
    'unidad ...',
    'vuelo ...',
    'pasajero ...',
    'cliente ...',
    'precio 0',
    'iva 3',
    'itinerario ...',
    '',
    'Reglas:',
    '- Hora en 24h (2:44pm → 14:44). Año siempre explícito.',
    '- Normaliza lugares (Midtonw → Hilton Midtown, Aeropuerto GDL).',
    '- traslado si casi siempre (aeropuerto↔hotel/oficina).',
    '- iva: 1 = sumar IVA, 2 = precio ya incluye IVA, 3 = sin IVA.',
    '- Si mencionan Suburban/Sprinter etc., ponlo en unidad.',
    '- itinerario = vuelo + nombres de pasajeros (+ parada extra si aplica).',
    '- No inventes precio; si no viene, usa precio 0.',
    '- No mezcles varios servicios en el mismo bloque.',
    '- Responde solo con los bloques, sin explicación.',
    '',
    '--- EJEMPLO DE SALIDA ---',
    '',
    'infocontratobloque',
    'fecha 13/12/2026 14:23',
    'origen Aeropuerto GDL',
    'destino Hilton Midtown',
    'traslado si',
    'pasajeros 1',
    'unidad Suburban',
    'vuelo AM793',
    'pasajero Hector Echeverria',
    'cliente NAD Global',
    'precio 0',
    'iva 3',
    'itinerario Vuelo AM793 · Hector Echeverria'
  ].join('\n');
}

function helpText() {
  return [
    '🚌 *RK Bot*',
    '',
    '*Contratos* → `/contrato`',
    '• Guía paso a paso',
    '',
    '*Bloque rápido*',
    '• `/infocontratobloque` → formato + ejemplo',
    '• `/promptbloque` → prompt completo para otra IA',
    '• Pegas 1 bloque limpio → crea 1 contrato',
    '',
    '*Mantenimiento* → `/mant`',
    '• Unidades, odómetro, servicios',
    '',
    '*Viajes* → `/viajes`',
    '• De hoy en adelante, 5 días agendados',
    '• Luego: ver 5 días más o un rango, ej. `28/12 al 05/01`',
    '',
    '*Choferes* → `/choferes`',
    '• Nómina: lunes a domingo de la semana pasada',
    '• Carga de esta semana: lunes hasta hoy',
    '',
    '*Caja* → `/ingreso`  `/egreso`  `/transferencia`  `/caja`',
    '• `/caja` grupos, cuentas y desglose por unidad',
    '• `/grupos` saldo por banco',
    '• `/unidad` totales por unidad',
    '• `/unidad starex` total y en qué cuentas está',
    '• `/transferencia` mueve dinero entre cuentas con una unidad',
    '• Rápido: `/ingreso 1500 bbva transit` y luego el folio o Sin contrato',
    '• Rápido: `/egreso 800 efectivo starex` y luego el folio o Sin contrato',
    '• Rápido: `/transferencia 1500 de hey a bbva starex`',
    '',
    'Comandos: /contrato  /viajes  /choferes  /ingreso  /egreso  /transferencia  /caja  /grupos  /unidad  /mant  /cancelar  /ayuda'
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
  parseInfoContratoBloque,
  infoContratoBloqueHelp,
  infoContratoBloquePrompt,
  helpText,
  IVA_RATE,
  calcIvaFromSubtotal,
  splitSubtotalFromGrossTotal,
  resolvePriceWithIva
};
