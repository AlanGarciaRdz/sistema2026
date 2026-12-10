const {
  parseDateTime,
  parseMoney,
  isAffirmative,
  isNegative,
  resolvePriceWithIva,
  calcIvaFromSubtotal
} = require('./botContractParse');
const { getSession, setSession, clearSession } = require('./botSessions');
const { resolveDefaultVehicleForPassengers } = require('./botVehicleResolve');

function toDisplayDate(isoYmd) {
  if (!isoYmd) return '—';
  const s = String(isoYmd).slice(0, 10);
  const [y, m, d] = s.split('-');
  if (!y || !m || !d) return s;
  return `${d}/${m}/${y}`;
}

function promptForStep(step) {
  switch (step) {
    case 'departure':
      return [
        '📅 *Fecha y hora de IDA*',
        '',
        'En *un solo mensaje*:',
        '`dd/mm/aaaa HH:MM`',
        '',
        'Ejemplos:',
        '• `15/12/2026 08:00`',
        '• `hoy 09:30`',
        '',
        '_/cancelar para salir_'
      ].join('\n');
    case 'origin':
      return '📍 *Origen*\n\n¿De dónde sale?\nEjemplo: `Hotel JW Marriott`';
    case 'destination':
      return '🏁 *Destino*\n\n¿A dónde va?\nEjemplo: `Aeropuerto`';
    case 'traslado':
      return [
        '🚐 *¿Es traslado?*',
        '',
        '• *si* → solo ida (un horario)',
        '• *no* → también te pido fecha y hora de regreso',
        '',
        'Responde: `si` o `no`'
      ].join('\n');
    case 'return':
      return [
        '🔙 *Fecha y hora de REGRESO*',
        '',
        'En *un solo mensaje*:',
        '`dd/mm/aaaa HH:MM`',
        '',
        'Ejemplo: `15/12/2026 18:00`'
      ].join('\n');
    case 'calendar_mode':
      return [
        '📅 *Calendario*',
        '',
        '¿Cómo sincronizo en Google Calendar?',
        '',
        '• *1* → un solo evento (unidad bloqueada de ida a regreso)',
        '• *2* → dos eventos (uno de salida y otro de regreso)',
        '',
        'Responde: `1` o `2`'
      ].join('\n');
    case 'itinerary':
      return [
        '🗺️ *Itinerario*',
        '',
        'Describe paradas o detalles del recorrido.',
        'O escribe `-` para omitirlo.',
        '',
        'Ejemplo: `Hotel → planta → aeropuerto`'
      ].join('\n');
    case 'passengers':
      return [
        '👥 *Pasajeros*',
        '',
        '¿Cuántos pasajeros van?',
        'Con eso elijo una unidad por defecto.',
        '',
        'Ejemplo: `18`'
      ].join('\n');
    case 'price':
      return '💰 *Precio*\n\nSolo el número (sin $).\nEjemplo: `8500`';
    case 'iva':
      return [
        '🧾 *IVA*',
        '',
        '¿Cómo va el monto?',
        '',
        '• *1* → *+ IVA* (el monto es subtotal; se suma 16%)',
        '• *2* → *ya incluye IVA* (el monto es total; se guarda ÷1.16)',
        '• *3* / *no* → sin IVA',
        '',
        'Responde: `1`, `2` o `3`'
      ].join('\n');
    case 'anticipo':
      return [
        '💵 *Anticipo*',
        '',
        'Monto, o `0` / `no` / `sin` → sin anticipo',
        '',
        'Ejemplo: `2000`'
      ].join('\n');
    case 'client':
      return [
        '👤 *Cliente*',
        '',
        'Nombre del cliente.',
        'O escribe `-` para omitirlo.'
      ].join('\n');
    default:
      return 'Escribe /contrato para empezar.';
  }
}

function buildSummary(draft) {
  const anticipo =
    draft.anticipo != null && draft.anticipo > 0
      ? `$${Number(draft.anticipo).toLocaleString('es-MX')}`
      : 'Sin anticipo';
  const unitLine = draft.vehicle_label
    ? `${draft.vehicle_label}${draft.unitType ? ` (${draft.unitType})` : ''}`
    : draft.unitType || 'Por asignar';
  const lines = [
    '📋 *Resumen del contrato*',
    '',
    `Tipo: *${draft.is_traslado ? 'Traslado (solo ida)' : 'Ida y regreso'}*`,
    `Ida: *${toDisplayDate(draft.start_date)} ${draft.departure_time || ''}*`,
    `Origen: *${draft.origin}*`,
    `Destino: *${draft.destination}*`
  ];
  if (!draft.is_traslado) {
    lines.push(`Regreso: *${toDisplayDate(draft.end_date)} ${draft.return_time || ''}*`);
  }
  const calLabel =
    draft.calendar_event_mode === 'blocked'
      ? '1 evento (unidad bloqueada)'
      : draft.calendar_event_mode === 'dual'
        ? '2 eventos (salida + regreso)'
        : '1 evento (solo ida)';
  const moneyFmt = (n) =>
    `$${Number(n).toLocaleString('es-MX', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
  let priceLines = [`Precio (subtotal): *${moneyFmt(draft.total_amount)}*`];
  if (draft.include_iva) {
    const { iva, grandTotal } = calcIvaFromSubtotal(draft.total_amount);
    const ivaNote =
      draft.iva_mode === 'includes'
        ? 'ya incluía IVA (convertido ÷1.16)'
        : '+ IVA 16%';
    priceLines = [
      `IVA: *${ivaNote}*`,
      `Subtotal: *${moneyFmt(draft.total_amount)}*`,
      `IVA 16%: *${moneyFmt(iva)}*`,
      `Total a cobrar: *${moneyFmt(grandTotal)}*`
    ];
  } else {
    priceLines.push('IVA: *sin IVA*');
  }

  lines.push(
    `Calendario: *${calLabel}*`,
    `Itinerario: *${draft.itinerary || '—'}*`,
    `Pasajeros: *${draft.passenger_count}*`,
    `Unidad: *${unitLine}*`,
    ...priceLines,
    `Anticipo: *${anticipo}*`,
    `Cliente: *${draft.client_name || '—'}*`
  );
  if (draft.capacityWarning) {
    lines.push('', '_⚠️ Ninguna unidad cubre ese cupo; se usó la más grande disponible._');
  }
  lines.push(
    '',
    '¿Lo creo?',
    'Responde *si* para crear o *no* para cancelar.',
    '(También puedes tocar los botones)'
  );
  return lines.join('\n');
}

function confirmKeyboard() {
  return {
    inline_keyboard: [
      [
        { text: '✅ Crear contrato', callback_data: 'contract_confirm_yes' },
        { text: '❌ Cancelar', callback_data: 'contract_confirm_no' }
      ]
    ]
  };
}

function startWizard(chatId) {
  setSession(chatId, {
    type: 'contract',
    step: 'departure',
    draft: {}
  });
  return promptForStep('departure');
}

async function handleWizardText(chatId, text) {
  const session = getSession(chatId);
  if (!session || session.type !== 'contract') {
    return null;
  }

  const raw = String(text || '').trim();
  const lower = raw.toLowerCase();

  if (lower === '/cancelar' || lower === 'cancelar') {
    clearSession(chatId);
    return { reply: 'Cancelado. Escribe /contrato cuando quieras empezar de nuevo.', cancelled: true };
  }

  const { step, draft } = session;

  if (step === 'departure') {
    const dt = parseDateTime(raw);
    if (!dt) {
      return {
        reply:
          'No entendí. Escribe *fecha y hora juntas*:\n`15/12/2026 08:00`\no `hoy 09:30`'
      };
    }
    draft.start_date = dt.date;
    draft.end_date = dt.date;
    draft.departure_time = dt.time;
    setSession(chatId, { type: 'contract', step: 'origin', draft });
    return {
      reply: `Ida: *${toDisplayDate(dt.date)} ${dt.time}*\n\n${promptForStep('origin')}`
    };
  }

  if (step === 'origin') {
    if (raw.length < 2) {
      return { reply: 'Origen muy corto. Ejemplo: `GDL`' };
    }
    draft.origin = raw;
    setSession(chatId, { type: 'contract', step: 'destination', draft });
    return { reply: promptForStep('destination') };
  }

  if (step === 'destination') {
    if (raw.length < 2) {
      return { reply: 'Destino muy corto. Ejemplo: `Tequila`' };
    }
    draft.destination = raw;
    setSession(chatId, { type: 'contract', step: 'traslado', draft });
    return { reply: promptForStep('traslado') };
  }

  if (step === 'traslado') {
    if (isAffirmative(raw)) {
      draft.is_traslado = true;
      draft.end_date = draft.start_date;
      draft.return_time = null;
      draft.calendar_event_mode = 'departure';
      setSession(chatId, { type: 'contract', step: 'itinerary', draft });
      return { reply: 'Traslado: *solo ida* (1 evento)\n\n' + promptForStep('itinerary') };
    }
    if (isNegative(raw)) {
      draft.is_traslado = false;
      setSession(chatId, { type: 'contract', step: 'return', draft });
      return { reply: promptForStep('return') };
    }
    return { reply: 'Responde *si* (traslado) o *no* (ida y regreso).' };
  }

  if (step === 'return') {
    const dt = parseDateTime(raw);
    if (!dt) {
      return {
        reply:
          'No entendí el regreso. Escribe *fecha y hora juntas*:\n`15/12/2026 18:00`'
      };
    }
    if (dt.date < draft.start_date) {
      return {
        reply: 'La fecha de regreso no puede ser antes de la ida. Intenta de nuevo.'
      };
    }
    draft.end_date = dt.date;
    draft.return_time = dt.time;
    setSession(chatId, { type: 'contract', step: 'calendar_mode', draft });
    return {
      reply: `Regreso: *${toDisplayDate(dt.date)} ${dt.time}*\n\n${promptForStep('calendar_mode')}`
    };
  }

  if (step === 'calendar_mode') {
    const one =
      ['1', 'uno', 'un', 'bloqueado', 'blocked', 'solo'].includes(lower) ||
      /^1\s*(evento)?$/.test(lower);
    const two =
      ['2', 'dos', 'dual', 'salida'].includes(lower) ||
      /^2\s*(eventos?)?$/.test(lower);
    if (one) {
      draft.calendar_event_mode = 'blocked';
      setSession(chatId, { type: 'contract', step: 'itinerary', draft });
      return {
        reply: 'Calendario: *1 evento* (unidad bloqueada)\n\n' + promptForStep('itinerary')
      };
    }
    if (two) {
      draft.calendar_event_mode = 'dual';
      setSession(chatId, { type: 'contract', step: 'itinerary', draft });
      return {
        reply: 'Calendario: *2 eventos* (salida + regreso)\n\n' + promptForStep('itinerary')
      };
    }
    return { reply: 'Responde *1* (un evento) o *2* (dos eventos).' };
  }

  if (step === 'itinerary') {
    if (raw === '-' || lower === 'omitir' || lower === 'no') {
      draft.itinerary = null;
    } else {
      draft.itinerary = raw;
    }
    setSession(chatId, { type: 'contract', step: 'passengers', draft });
    return { reply: promptForStep('passengers') };
  }

  if (step === 'passengers') {
    const n = parseInt(raw.replace(/[^\d]/g, ''), 10);
    if (!Number.isFinite(n) || n <= 0 || n > 80) {
      return { reply: 'Indica un número de pasajeros válido, ej: `18`' };
    }
    const vehicle = await resolveDefaultVehicleForPassengers(n);
    draft.passenger_count = n;
    draft.vehicle_id = vehicle?.id || null;
    draft.vehicle_label = vehicle?.label || null;
    draft.vehicle_code = vehicle?.vehicle_code || null;
    draft.license_plate = vehicle?.license_plate || null;
    draft.unitType = vehicle?.unitType || null;
    draft.capacityWarning = Boolean(vehicle?.capacityWarning);
    draft.vehicle = vehicle?.id
      ? {
          id: vehicle.id,
          vehicle_code: vehicle.vehicle_code,
          license_plate: vehicle.license_plate,
          brand: vehicle.brand,
          model: vehicle.model,
          vehicle_type: vehicle.vehicle_type,
          passenger_capacity: vehicle.passenger_capacity
        }
      : null;

    setSession(chatId, { type: 'contract', step: 'price', draft });
    const unitMsg = draft.vehicle_label
      ? `Unidad sugerida: *${draft.vehicle_label}* (${draft.unitType || 'tipo auto'})`
      : `Tipo sugerido: *${draft.unitType || 'Por asignar'}* (sin unidad en catálogo)`;
    return {
      reply: `Pasajeros: *${n}*\n${unitMsg}\n\n${promptForStep('price')}`
    };
  }

  if (step === 'price') {
    const price = parseMoney(raw);
    if (price == null || price < 0) {
      return { reply: 'Precio no válido. Solo número, ej: `8500`' };
    }
    draft.price_raw = price;
    setSession(chatId, { type: 'contract', step: 'iva', draft });
    return {
      reply: `Precio capturado: *$${price.toLocaleString('es-MX')}*\n\n${promptForStep('iva')}`
    };
  }

  if (step === 'iva') {
    let mode = null;
    if (
      ['1', '+', '+iva', 'sumar', 'agregar', 'mas', 'más'].includes(lower) ||
      /^(1|sumar|\+)\s*(iva)?$/.test(lower)
    ) {
      mode = 'add';
    } else if (
      ['2', 'incluye', 'incluido', 'ya', 'con'].includes(lower) ||
      /^(2|ya\s*incluye|incluye)/.test(lower)
    ) {
      mode = 'includes';
    } else if (
      ['3', 'no', 'n', 'sin', 'ninguno', '0'].includes(lower) ||
      /^sin\s*iva$/.test(lower)
    ) {
      mode = 'none';
    }
    if (!mode) {
      return { reply: 'Responde *1* (+ IVA), *2* (ya incluye IVA) o *3* (sin IVA).' };
    }

    const resolved = resolvePriceWithIva(draft.price_raw, mode);
    draft.total_amount = resolved.total_amount;
    draft.include_iva = resolved.include_iva;
    draft.iva_price_includes_tax = resolved.iva_price_includes_tax;
    draft.iva_mode = resolved.iva_mode;
    draft.iva_amount = resolved.iva;
    draft.grand_total = resolved.grandTotal;

    setSession(chatId, { type: 'contract', step: 'anticipo', draft });

    const moneyFmt = (n) =>
      `$${Number(n).toLocaleString('es-MX', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
    let confirmIva;
    if (mode === 'add') {
      confirmIva = `+ IVA: subtotal ${moneyFmt(resolved.subtotal)} → total ${moneyFmt(resolved.grandTotal)}`;
    } else if (mode === 'includes') {
      confirmIva = `Ya incluye IVA: total ${moneyFmt(resolved.grandTotal)} → se guarda subtotal ${moneyFmt(resolved.subtotal)}`;
    } else {
      confirmIva = `Sin IVA: ${moneyFmt(resolved.total_amount)}`;
    }
    return { reply: `${confirmIva}\n\n${promptForStep('anticipo')}` };
  }

  if (step === 'anticipo') {
    if (['0', 'no', 'sin', 'ninguno', 'n'].includes(lower)) {
      draft.anticipo = null;
    } else {
      const ant = parseMoney(raw);
      if (ant == null || ant < 0) {
        return { reply: 'Anticipo no válido. Monto (ej. `2000`) o `no` / `0`' };
      }
      draft.anticipo = ant > 0 ? ant : null;
    }
    setSession(chatId, { type: 'contract', step: 'client', draft });
    return { reply: promptForStep('client') };
  }

  if (step === 'client') {
    if (raw === '-' || lower === 'omitir' || lower === 'no') {
      draft.client_name = null;
    } else {
      draft.client_name = raw;
    }
    setSession(chatId, { type: 'contract', step: 'confirm', draft });
    return {
      reply: buildSummary(draft),
      replyMarkup: confirmKeyboard()
    };
  }

  if (step === 'confirm') {
    if (['si', 'sí', 's', 'ok', 'yes', 'crear'].includes(lower)) {
      clearSession(chatId);
      return { reply: 'Creando contrato…', create: draft, done: true };
    }
    if (['no', 'n', 'cancelar'].includes(lower)) {
      clearSession(chatId);
      return { reply: 'Cancelado. Escribe /contrato para otro.', cancelled: true };
    }
    return {
      reply: 'Responde *si* para crear o *no* para cancelar.',
      replyMarkup: confirmKeyboard()
    };
  }

  clearSession(chatId);
  return { reply: 'Sesión inválida. Escribe /contrato otra vez.' };
}

async function handleWizardCallback(chatId, data) {
  const session = getSession(chatId);
  if (!session || session.type !== 'contract' || session.step !== 'confirm') {
    return { reply: 'No hay un contrato pendiente de confirmar. Usa /contrato.' };
  }
  if (data === 'contract_confirm_yes') {
    const draft = session.draft;
    clearSession(chatId);
    return { reply: 'Creando contrato…', create: draft, done: true };
  }
  if (data === 'contract_confirm_no') {
    clearSession(chatId);
    return { reply: 'Cancelado. Escribe /contrato para otro.', cancelled: true };
  }
  return { reply: 'Opción no reconocida.' };
}

function hasActiveWizard(chatId) {
  const s = getSession(chatId);
  return Boolean(s && s.type === 'contract');
}

module.exports = {
  startWizard,
  handleWizardText,
  handleWizardCallback,
  hasActiveWizard,
  promptForStep,
  toDisplayDate
};
