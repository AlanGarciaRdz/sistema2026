const pool = require('../config/db');
const { ensureContractAdminRefs } = require('../utils/ensureContractAdminRefs');
const {
  generateContractNumber,
  parseContractMessage,
  parseInfoContratoBloque,
  infoContratoBloqueHelp,
  infoContratoBloquePrompt,
  helpText,
  resolvePriceWithIva,
  calcIvaFromSubtotal
} = require('../utils/botContractParse');
const {
  startWizard,
  handleWizardText,
  handleWizardCallback,
  hasActiveWizard
} = require('../utils/botContractWizard');
const {
  startMaintenanceWizard,
  handleMaintenanceText,
  handleMaintenanceCallback,
  hasActiveMaintenanceWizard
} = require('../utils/botMaintenanceWizard');
const { patchVehicleMileage, postMaintenance } = require('../utils/botMaintenanceApi');
const { clearSession } = require('../utils/botSessions');
const { resolveDefaultVehicleForPassengers } = require('../utils/botVehicleResolve');
const { vehicleCodeToBusinessUnit } = require('../utils/businessUnits');
const { syncRowToGoogleCalendar } = require('./contractsController');
const {
  startCashWizard,
  startTransferWizard,
  startCashBalance,
  handleCashText,
  handleCashCallback,
  hasActiveCashWizard,
  tryQuickCash,
  tryQuickTransfer
} = require('../utils/botCashWizard');
const {
  saveCashMovement,
  saveCashTransfer,
  formatCashSaved,
  formatTransferSaved,
  formatBankGroups,
  formatUnitBalances,
  parseCashQuery
} = require('../utils/botCashApi');
const {
  hasActiveAgendaWizard,
  startTripsAgenda,
  startDriversMenu,
  handleAgendaText,
  handleAgendaCallback,
  isAgendaCallback
} = require('../utils/botAgendaWizard');
const { parseDateRangeText, nextFiveDaysRange } = require('../utils/botAgendaApi');

async function findOrCreateClient(name, phone) {
  const cleanName = String(name || '').trim();
  if (!cleanName) return null;

  const existing = await pool.query(
    `SELECT id, name, phone FROM clients
     WHERE LOWER(TRIM(name)) = LOWER(TRIM($1))
     LIMIT 1`,
    [cleanName]
  );
  if (existing.rows[0]) {
    if (phone && !existing.rows[0].phone) {
      await pool.query('UPDATE clients SET phone = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2', [
        phone,
        existing.rows[0].id
      ]);
    }
    return existing.rows[0].id;
  }

  const created = await pool.query(
    `INSERT INTO clients (name, phone) VALUES ($1, $2) RETURNING id`,
    [cleanName, phone || null]
  );
  return created.rows[0].id;
}

/**
 * Crea contrato (+ anticipo opcional + unidad por pasajeros + sync calendario).
 */
async function createQuickContract(payload) {
  await ensureContractAdminRefs();

  const startDate = payload.start_date || new Date().toISOString().slice(0, 10);
  const endDate = payload.end_date || startDate;
  const origin = String(payload.origin || '').trim();
  const destination = String(payload.destination || '').trim();

  // total_amount en DB = siempre subtotal (igual que el panel).
  // iva_mode: add = sumar 16%; includes = monto bruto ÷1.16; none = sin IVA.
  let ivaMode = payload.iva_mode || null;
  if (!ivaMode) {
    if (payload.iva_price_includes_tax || payload.ivaPriceIncludesTax) ivaMode = 'includes';
    else if (payload.include_iva || payload.includeIva) ivaMode = 'add';
    else ivaMode = 'none';
  }
  const priceInput =
    payload.price_raw != null && payload.price_raw !== ''
      ? parseFloat(payload.price_raw)
      : parseFloat(payload.total_amount);
  const ivaResolved = resolvePriceWithIva(priceInput, ivaMode);
  const totalAmount = ivaResolved.total_amount;
  const includeIva = ivaResolved.include_iva;
  const ivaPriceIncludesTax = ivaResolved.iva_price_includes_tax;

  const anticipoAmount =
    payload.anticipo != null && payload.anticipo !== ''
      ? parseFloat(payload.anticipo)
      : null;
  let passengerCount =
    payload.passenger_count != null && payload.passenger_count !== ''
      ? parseInt(payload.passenger_count, 10)
      : null;
  if (!Number.isFinite(passengerCount) || passengerCount <= 0) passengerCount = null;

  if (!origin || !destination) {
    const err = new Error('origen y destino son obligatorios');
    err.status = 400;
    throw err;
  }
  if (!Number.isFinite(totalAmount) || totalAmount < 0) {
    const err = new Error('precio / total_amount inválido');
    err.status = 400;
    throw err;
  }

  let clientId = payload.client_id || null;
  if (!clientId && payload.client_name) {
    clientId = await findOrCreateClient(payload.client_name, payload.contact_phone);
  }

  let vehicle = payload.vehicle || null;
  let unitType = payload.unitType || null;
  if (!vehicle && passengerCount) {
    const resolved = await resolveDefaultVehicleForPassengers(passengerCount);
    if (resolved?.id) {
      vehicle = {
        id: resolved.id,
        vehicle_code: resolved.vehicle_code,
        license_plate: resolved.license_plate,
        brand: resolved.brand,
        model: resolved.model,
        vehicle_type: resolved.vehicle_type,
        passenger_capacity: resolved.passenger_capacity
      };
    }
    unitType = unitType || resolved?.unitType || null;
  }

  const vehicleName =
    payload.vehicle_name ||
    vehicle?.license_plate ||
    vehicle?.vehicle_code ||
    payload.license_plate ||
    payload.vehicle_code ||
    null;

  const isTraslado = Boolean(payload.is_traslado);
  const departureTime =
    payload.departure_time || payload.service_time || null;
  const returnTime = isTraslado
    ? null
    : payload.return_time || null;
  const itineraryRaw = payload.itinerary;
  const itinerary =
    itineraryRaw != null && String(itineraryRaw).trim() && String(itineraryRaw).trim() !== '-'
      ? String(itineraryRaw).trim()
      : null;

  const contractNumber = payload.contract_number || generateContractNumber();
  // Traslado → solo ida (departure). Ida/regreso → dual o blocked (elige el usuario).
  let calendarEventMode = payload.calendar_event_mode || payload.calendarEventMode;
  if (isTraslado) {
    calendarEventMode = 'departure';
  } else if (calendarEventMode !== 'blocked' && calendarEventMode !== 'dual') {
    calendarEventMode = 'dual';
  }

  if (payload.unitType && !unitType) unitType = payload.unitType;
  if (payload.unidad && !unitType) unitType = String(payload.unidad).trim();

  const notesObj = {
    mode: 'contrato',
    contactName: payload.contact_name || payload.client_name || '',
    contactPhone: payload.contact_phone || '',
    departureTime: departureTime || '',
    returnTime: returnTime || '',
    unitType: unitType || '',
    vehicle: vehicle || null,
    uiNotes: payload.notes_text || 'Creado desde bot',
    source: payload.source_block || 'telegram_bot',
    isTraslado,
    calendarEventMode
  };
  if (includeIva) notesObj.includeIva = true;
  if (ivaPriceIncludesTax) notesObj.ivaPriceIncludesTax = true;

  const result = await pool.query(
    `INSERT INTO contracts (
      contract_number, quote_id, client_id, start_date, end_date,
      origin, origin_maps, destination, destination_maps,
      itinerary, passenger_count, total_amount, status,
      notes, num_units, event_type, vehicle_name
    ) VALUES ($1, NULL, $2, $3, $4, $5, NULL, $6, NULL, $7, $8, $9, $10, $11, 1, $12, $13)
    RETURNING *`,
    [
      contractNumber,
      clientId,
      startDate,
      endDate,
      origin,
      destination,
      itinerary,
      passengerCount,
      totalAmount,
      payload.status || 'Agendado',
      JSON.stringify(notesObj),
      'Contrato',
      vehicleName
    ]
  );

  let contract = result.rows[0];
  let payment = null;

  if (Number.isFinite(anticipoAmount) && anticipoAmount > 0) {
    const payRes = await pool.query(
      `INSERT INTO payments (
        contract_id, contract_number, payment_type, amount, payment_method,
        payment_account_id, payment_date, invoice_number, iva_amount, notes, business_unit
      ) VALUES ($1, $2, $3, $4, $5, NULL, $6, NULL, NULL, $7, $8)
      RETURNING *`,
      [
        contract.id,
        contractNumber,
        'Anticipo',
        anticipoAmount,
        payload.payment_method || 'Efectivo',
        startDate,
        JSON.stringify({ source: 'telegram_bot' }),
        payload.business_unit ||
          vehicleCodeToBusinessUnit(vehicle?.vehicle_code || payload.unitType) ||
          null
      ]
    );
    payment = payRes.rows[0];
  }

  let calendarSynced = false;
  let calendarError = null;
  if (process.env.GOOGLE_CALENDAR_SCRIPT_URL) {
    try {
      const clientName = payload.client_name || 'Cliente';
      await syncRowToGoogleCalendar(contract, clientName, vehicleName);
      const fresh = await pool.query('SELECT * FROM contracts WHERE id = $1', [contract.id]);
      contract = fresh.rows[0] || contract;
      calendarSynced = true;
    } catch (err) {
      calendarError = err.message || 'Error calendario';
      console.error('Bot calendar sync:', calendarError);
    }
  }

  return {
    contract,
    payment,
    anticipo: anticipoAmount > 0 ? anticipoAmount : null,
    vehicleLabel: vehicleName || unitType || null,
    calendarSynced,
    calendarError
  };
}

function formatContractReply({ contract, anticipo, vehicleLabel, calendarSynced, calendarError }) {
  let notes = {};
  try {
    notes = typeof contract.notes === 'string' ? JSON.parse(contract.notes || '{}') : contract.notes || {};
  } catch {
    notes = {};
  }
  const calLabel =
    notes.calendarEventMode === 'blocked'
      ? '1 evento (unidad bloqueada)'
      : notes.calendarEventMode === 'dual'
        ? '2 eventos (salida + regreso)'
        : '1 evento (solo ida)';
  const lines = [
    '✅ Contrato creado',
    `Folio: *${contract.contract_number}*`,
    `Tipo: ${notes.isTraslado ? 'Traslado (solo ida)' : 'Ida y regreso'}`,
    `Ida: ${String(contract.start_date).slice(0, 10)} ${notes.departureTime || ''}`.trim(),
    `Ruta: ${contract.origin} → ${contract.destination}`
  ];
  if (!notes.isTraslado && notes.returnTime) {
    lines.push(
      `Regreso: ${String(contract.end_date).slice(0, 10)} ${notes.returnTime}`.trim()
    );
  }
  lines.push(`Calendario: ${calLabel}`);
  if (contract.itinerary) lines.push(`Itinerario: ${contract.itinerary}`);
  const moneyFmt = (n) =>
    `$${Number(n).toLocaleString('es-MX', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
  if (notes.includeIva) {
    const { subtotal, iva, grandTotal } = calcIvaFromSubtotal(contract.total_amount);
    lines.push(
      `Subtotal: ${moneyFmt(subtotal)}`,
      `IVA 16%: ${moneyFmt(iva)}`,
      `Total: ${moneyFmt(grandTotal)}`
    );
  } else {
    lines.push(`Precio: ${moneyFmt(contract.total_amount)} (sin IVA)`);
  }
  lines.push(
    `Pasajeros: ${contract.passenger_count != null ? contract.passenger_count : '—'}`
  );
  if (vehicleLabel) lines.push(`Unidad: ${vehicleLabel}`);
  if (anticipo) {
    lines.push(`Anticipo: $${Number(anticipo).toLocaleString('es-MX')}`);
  }
  lines.push(`Estado: ${contract.status}`);
  if (calendarSynced) lines.push('📅 Calendario: sincronizado');
  else if (calendarError) lines.push(`📅 Calendario: no se pudo sync (${calendarError})`);
  return lines.join('\n');
}

/** POST /api/bot/contract */
const postBotContract = async (req, res) => {
  try {
    let payload = req.body || {};
    if (payload.text && typeof payload.text === 'string') {
      const parsed = parseContractMessage(payload.text);
      if (!parsed.ok) {
        return res.status(400).json({ success: false, error: parsed.error });
      }
      payload = { ...parsed.data, ...payload };
    }

    const result = await createQuickContract(payload);
    res.status(201).json({
      success: true,
      data: result.contract,
      payment: result.payment,
      message: formatContractReply(result)
    });
  } catch (error) {
    console.error('Error bot contract:', error);
    res.status(error.status || 500).json({ success: false, error: error.message });
  }
};

function isTelegramUserAllowed(userId) {
  const raw = String(process.env.TELEGRAM_ALLOWED_USER_IDS || '').trim();
  if (!raw) return true;
  const allowed = raw.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
  return allowed.includes(String(userId));
}

async function telegramSendMessage(chatId, text, extra = {}) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN no configurado');
  const url = `https://api.telegram.org/bot${token}/sendMessage`;
  const body = {
    chat_id: chatId,
    text,
    parse_mode: 'Markdown',
    ...extra
  };
  if (extra.reply_markup) {
    body.reply_markup = extra.reply_markup;
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const data = await res.json();
  if (!data.ok) {
    if (String(data.description || '').includes('parse')) {
      const plain = { ...body, text: text.replace(/[*_`]/g, '') };
      delete plain.parse_mode;
      const retry = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(plain)
      });
      return retry.json();
    }
    console.error('Telegram sendMessage error:', data);
  }
  return data;
}

async function telegramAnswerCallback(callbackQueryId, text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  await fetch(`https://api.telegram.org/bot${token}/answerCallbackQuery`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      callback_query_id: callbackQueryId,
      text: text || undefined
    })
  });
}

async function applyWizardResult(chatId, result) {
  if (!result) return;

  if (result.create) {
    try {
      const created = await createQuickContract(result.create);
      await telegramSendMessage(chatId, formatContractReply(created));
    } catch (err) {
      await telegramSendMessage(chatId, `❌ Error al crear: ${err.message}`);
    }
    return;
  }

  if (result.patchMileage) {
    try {
      const { vehicleId, km, date, vehicleLabel } = result.patchMileage;
      await patchVehicleMileage(vehicleId, km, date);
      await telegramSendMessage(
        chatId,
        `✅ Odómetro actualizado\n${vehicleLabel || 'Unidad'}: *${Number(km).toLocaleString('es-MX')} km*`
      );
    } catch (err) {
      await telegramSendMessage(chatId, `❌ Error odómetro: ${err.message}`);
    }
    return;
  }

  if (result.createCash) {
    try {
      const saved = await saveCashMovement(result.createCash);
      await telegramSendMessage(chatId, formatCashSaved(saved));
    } catch (err) {
      await telegramSendMessage(chatId, `❌ Error al guardar: ${err.message}`);
    }
    return;
  }

  if (result.createTransfer) {
    try {
      const saved = await saveCashTransfer(result.createTransfer);
      await telegramSendMessage(chatId, formatTransferSaved(saved));
    } catch (err) {
      await telegramSendMessage(chatId, `❌ Error al transferir: ${err.message}`);
    }
    return;
  }

  if (result.createMaintenance) {
    try {
      const d = result.createMaintenance;
      const payload = {
        vehicle_id: d.vehicle_id,
        maintenance_date: d.maintenance_date || new Date().toISOString().slice(0, 10),
        mileage: d.mileage != null ? d.mileage : null,
        maintenance_type: d.maintenance_type || null,
        cost: d.cost != null ? d.cost : null,
        payment_account_id: null,
        workshop: d.workshop || null,
        notes: d.notes || null,
        service_item_id: d.service_item_id || null,
        next_service_km: null,
        interval_km: d.interval_km || null
      };
      const saved = await postMaintenance(payload);
      const row = saved?.data || {};
      const lines = [
        '✅ Mantenimiento registrado',
        `Unidad: *${d.vehicle_label || row.vehicle_id}*`,
        `Servicio: *${row.maintenance_type || d.maintenance_type || '—'}*`,
        `Odómetro: *${
          row.mileage != null ? Number(row.mileage).toLocaleString('es-MX') : '—'
        } km*`
      ];
      if (row.workshop || d.workshop) lines.push(`Taller: ${row.workshop || d.workshop}`);
      if (d.notes) lines.push(`Detalle: ${d.notes}`);
      if (row.cost != null || d.cost != null) {
        lines.push(
          `Costo: $${Number(row.cost != null ? row.cost : d.cost).toLocaleString('es-MX')}`
        );
      }
      await telegramSendMessage(chatId, lines.join('\n'));
    } catch (err) {
      await telegramSendMessage(chatId, `❌ Error al guardar: ${err.message}`);
    }
    return;
  }

  const replies = Array.isArray(result.replies)
    ? result.replies
    : result.reply
      ? [result.reply]
      : [];
  for (let i = 0; i < replies.length; i += 1) {
    const extra = {};
    if (result.replyMarkup && i === replies.length - 1) {
      extra.reply_markup = result.replyMarkup;
    }
    await telegramSendMessage(chatId, replies[i], extra);
  }
}

async function handleTelegramText(message) {
  const chatId = message.chat.id;
  const fromId = message.from?.id;
  const text = String(message.text || '').trim();

  if (!isTelegramUserAllowed(fromId)) {
    await telegramSendMessage(chatId, 'No autorizado. Pide que agreguen tu user id al bot.');
    return { handled: true, reason: 'forbidden' };
  }

  const cmd = text.toLowerCase();

  if (cmd === '/start' || cmd === '/ayuda' || cmd === 'ayuda' || cmd === 'help') {
    await telegramSendMessage(chatId, helpText());
    return { handled: true };
  }

  if (
    cmd === '/promptbloque' ||
    cmd === 'promptbloque' ||
    cmd === '/prompt' ||
    cmd === 'prompt'
  ) {
    // Sin Markdown: el prompt debe copiarse tal cual a otra IA
    await telegramSendMessage(chatId, infoContratoBloquePrompt(), { parse_mode: undefined });
    return { handled: true, prompt: true };
  }

  if (cmd === '/cancelar' || cmd === 'cancelar') {
    clearSession(chatId);
    await telegramSendMessage(chatId, 'Listo, cancelado. Escribe /contrato, /viajes, /choferes, /mant, /ingreso o /egreso.');
    return { handled: true };
  }

  // Bloque limpio: infocontratobloque / servicio (1 mensaje = 1 contrato)
  if (
    cmd.startsWith('infocontratobloque') ||
    cmd.startsWith('/infocontratobloque') ||
    ((cmd.startsWith('servicio') || cmd.startsWith('/servicio')) && text.includes('\n'))
  ) {
    clearSession(chatId);
    if (!text.includes('\n') || !/origen|destino/i.test(text)) {
      await telegramSendMessage(chatId, infoContratoBloqueHelp());
      return { handled: true, help: true };
    }
    const parsed = parseInfoContratoBloque(text);
    if (!parsed.ok) {
      await telegramSendMessage(
        chatId,
        `❌ ${parsed.error}\n\nEscribe /infocontratobloque para ver el formato.`
      );
      return { handled: true, error: parsed.error };
    }
    try {
      const result = await createQuickContract(parsed.data);
      await telegramSendMessage(chatId, formatContractReply(result));
      return { handled: true, contract: result.contract, block: true };
    } catch (err) {
      await telegramSendMessage(chatId, `❌ Error al crear: ${err.message}`);
      return { handled: true, error: err.message };
    }
  }

  // Bloque legado: contrato + líneas
  if (
    (cmd.startsWith('contrato') || cmd.startsWith('/contrato')) &&
    text.includes('\n') &&
    /origen|destino|precio/i.test(text)
  ) {
    clearSession(chatId);
    const parsed = parseContractMessage(text);
    if (!parsed.ok) {
      await telegramSendMessage(chatId, `❌ ${parsed.error}\n\nO escribe solo /contrato para ir paso a paso.`);
      return { handled: true, error: parsed.error };
    }
    try {
      const result = await createQuickContract(parsed.data);
      await telegramSendMessage(chatId, formatContractReply(result));
      return { handled: true, contract: result.contract };
    } catch (err) {
      await telegramSendMessage(chatId, `❌ Error al crear: ${err.message}`);
      return { handled: true, error: err.message };
    }
  }

  if (cmd === '/contrato' || cmd === 'contrato') {
    clearSession(chatId);
    const prompt = startWizard(chatId);
    await telegramSendMessage(chatId, prompt);
    return { handled: true, wizard: true };
  }

  if (
    cmd === '/viajes' ||
    cmd === 'viajes' ||
    cmd === '/agenda' ||
    cmd === 'agenda' ||
    cmd.startsWith('/viajes ') ||
    cmd.startsWith('viajes ') ||
    cmd.startsWith('/agenda ') ||
    cmd.startsWith('agenda ')
  ) {
    clearSession(chatId);
    try {
      const extra = text.replace(/^\/?viajes\s*/i, '').replace(/^\/?agenda\s*/i, '').trim();
      let range = nextFiveDaysRange();
      if (extra) {
        const parsed = parseDateRangeText(extra);
        if (!parsed.ok) {
          await telegramSendMessage(chatId, `❌ ${parsed.error}`);
          return { handled: true };
        }
        range = parsed;
      }
      const result = await startTripsAgenda(chatId, range);
      await applyWizardResult(chatId, result);
    } catch (err) {
      await telegramSendMessage(chatId, `❌ Error viajes: ${err.message}`);
    }
    return { handled: true, wizard: true };
  }

  if (
    cmd === '/choferes' ||
    cmd === 'choferes' ||
    cmd === '/nomina' ||
    cmd === 'nomina' ||
    cmd === '/nómina' ||
    cmd === 'nómina'
  ) {
    clearSession(chatId);
    try {
      const result = await startDriversMenu(chatId);
      await applyWizardResult(chatId, result);
    } catch (err) {
      await telegramSendMessage(chatId, `❌ Error choferes: ${err.message}`);
    }
    return { handled: true, wizard: true };
  }

  const cashQuery = parseCashQuery(text);
  const explicitCashCommand = /^\/?(caja|saldos|grupos|bancos|grupo|unidad(?:es)?)\b/i.test(text)
    || /^(saldo por grupo)$/i.test(text);
  if (cashQuery && explicitCashCommand) {
    clearSession(chatId);
    try {
      if (cashQuery.type === 'caja') {
        const result = await startCashBalance();
        await applyWizardResult(chatId, result);
      } else if (cashQuery.type === 'groups') {
        await applyWizardResult(chatId, { replies: await formatBankGroups() });
      } else if (cashQuery.type === 'units') {
        await applyWizardResult(chatId, { replies: await formatUnitBalances({ kind: 'all' }) });
      } else {
        await applyWizardResult(chatId, { replies: await formatUnitBalances(cashQuery.match) });
      }
    } catch (err) {
      await telegramSendMessage(chatId, `❌ Error caja: ${err.message}`);
    }
    return { handled: true };
  }

  if (cmd === '/movimiento' || cmd === 'movimiento' || cmd === '/caja-nuevo') {
    clearSession(chatId);
    try {
      const result = await startCashWizard(chatId, null);
      await applyWizardResult(chatId, result);
    } catch (err) {
      await telegramSendMessage(chatId, `❌ Error caja: ${err.message}`);
    }
    return { handled: true, wizard: true };
  }

  if (
    cmd === '/ingreso' ||
    cmd === 'ingreso' ||
    cmd.startsWith('/ingreso ') ||
    cmd.startsWith('ingreso ')
  ) {
    clearSession(chatId);
    try {
      const quick = await tryQuickCash(chatId, text);
      if (quick) {
        await applyWizardResult(chatId, quick);
      } else {
        const result = await startCashWizard(chatId, 'ingreso');
        await applyWizardResult(chatId, result);
      }
    } catch (err) {
      await telegramSendMessage(chatId, `❌ Error ingreso: ${err.message}`);
    }
    return { handled: true, wizard: true };
  }

  if (
    cmd === '/transferencia' ||
    cmd === 'transferencia' ||
    cmd === '/traspaso' ||
    cmd === 'traspaso' ||
    cmd.startsWith('/transferencia ') ||
    cmd.startsWith('transferencia ') ||
    cmd.startsWith('/traspaso ') ||
    cmd.startsWith('traspaso ')
  ) {
    clearSession(chatId);
    try {
      const quick = await tryQuickTransfer(chatId, text);
      if (quick) {
        await applyWizardResult(chatId, quick);
      } else {
        const result = await startTransferWizard(chatId);
        await applyWizardResult(chatId, result);
      }
    } catch (err) {
      await telegramSendMessage(chatId, `❌ Error transferencia: ${err.message}`);
    }
    return { handled: true, wizard: true };
  }

  if (
    cmd === '/egreso' ||
    cmd === 'egreso' ||
    cmd.startsWith('/egreso ') ||
    cmd.startsWith('egreso ')
  ) {
    clearSession(chatId);
    try {
      const quick = await tryQuickCash(chatId, text);
      if (quick) {
        await applyWizardResult(chatId, quick);
      } else {
        const result = await startCashWizard(chatId, 'egreso');
        await applyWizardResult(chatId, result);
      }
    } catch (err) {
      await telegramSendMessage(chatId, `❌ Error egreso: ${err.message}`);
    }
    return { handled: true, wizard: true };
  }

  if (cmd === '/mant' || cmd === 'mant' || cmd === '/mantenimiento' || cmd === 'mantenimiento') {
    clearSession(chatId);
    try {
      const result = await startMaintenanceWizard(chatId);
      await applyWizardResult(chatId, result);
    } catch (err) {
      await telegramSendMessage(chatId, `❌ Error flota: ${err.message}`);
    }
    return { handled: true, wizard: true };
  }

  if (hasActiveCashWizard(chatId)) {
    const result = await handleCashText(chatId, text);
    await applyWizardResult(chatId, result);
    return { handled: true, wizard: true };
  }

  if (hasActiveMaintenanceWizard(chatId)) {
    const result = await handleMaintenanceText(chatId, text);
    await applyWizardResult(chatId, result);
    return { handled: true, wizard: true };
  }

  if (hasActiveWizard(chatId)) {
    const result = await handleWizardText(chatId, text);
    await applyWizardResult(chatId, result);
    return { handled: true, wizard: true };
  }

  if (hasActiveAgendaWizard(chatId)) {
    const result = await handleAgendaText(chatId, text);
    await applyWizardResult(chatId, result);
    return { handled: true, wizard: true };
  }

  if (cashQuery) {
    try {
      if (cashQuery.type === 'caja') {
        const result = await startCashBalance();
        await applyWizardResult(chatId, result);
      } else if (cashQuery.type === 'groups') {
        await applyWizardResult(chatId, { replies: await formatBankGroups() });
      } else if (cashQuery.type === 'units') {
        await applyWizardResult(chatId, { replies: await formatUnitBalances({ kind: 'all' }) });
      } else {
        await applyWizardResult(chatId, { replies: await formatUnitBalances(cashQuery.match) });
      }
    } catch (err) {
      await telegramSendMessage(chatId, `❌ Error caja: ${err.message}`);
    }
    return { handled: true };
  }

  await telegramSendMessage(
    chatId,
    'No entendí. Escribe */contrato*, */viajes*, */choferes*, */ingreso*, */egreso*, */transferencia*, */caja*, */grupos*, */unidad starex*, */mant* o */ayuda*.'
  );
  return { handled: true, reason: 'unknown' };
}

async function handleTelegramCallback(callbackQuery) {
  const chatId = callbackQuery.message?.chat?.id;
  const fromId = callbackQuery.from?.id;
  const data = callbackQuery.data || '';

  if (!chatId) return;

  if (!isTelegramUserAllowed(fromId)) {
    await telegramAnswerCallback(callbackQuery.id, 'No autorizado');
    return;
  }

  await telegramAnswerCallback(callbackQuery.id);

  if (data.startsWith('cash_') || hasActiveCashWizard(chatId)) {
    const result = await handleCashCallback(chatId, data);
    await applyWizardResult(chatId, result);
    return;
  }

  if (data.startsWith('mant_') || hasActiveMaintenanceWizard(chatId)) {
    const result = await handleMaintenanceCallback(chatId, data);
    await applyWizardResult(chatId, result);
    return;
  }

  if (isAgendaCallback(data) || hasActiveAgendaWizard(chatId)) {
    const result = await handleAgendaCallback(chatId, data);
    await applyWizardResult(chatId, result);
    return;
  }

  const result = await handleWizardCallback(chatId, data);
  await applyWizardResult(chatId, result);
}

/** POST /api/bot/telegram/webhook */
const postTelegramWebhook = async (req, res) => {
  try {
    const update = req.body || {};
    if (update.callback_query) {
      await handleTelegramCallback(update.callback_query);
    } else {
      const message = update.message || update.edited_message;
      if (message?.text) {
        await handleTelegramText(message);
      }
    }
    res.json({ ok: true });
  } catch (error) {
    console.error('Telegram webhook error:', error);
    res.json({ ok: true });
  }
};

const getBotHelp = (_req, res) => {
  res.json({ success: true, help: helpText() });
};

module.exports = {
  postBotContract,
  postTelegramWebhook,
  getBotHelp,
  createQuickContract,
  handleTelegramText,
  handleTelegramCallback,
  telegramSendMessage,
  formatContractReply
};
