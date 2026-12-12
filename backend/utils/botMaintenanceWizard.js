const { parseMoney, isAffirmative, isNegative } = require('./botContractParse');
const { getSession, setSession, clearSession } = require('./botSessions');
const {
  fetchFleetOverview,
  patchVehicleMileage,
  postMaintenance
} = require('./botMaintenanceApi');

const STATUS_ICON = {
  overdue: '🔴',
  critical: '🟠',
  warning: '🟡',
  ok: '🟢',
  unknown: '⚪'
};

const STATUS_LABEL = {
  overdue: 'Vencido',
  critical: 'Urgente',
  warning: 'Próximo',
  ok: 'En tiempo',
  unknown: 'Sin dato'
};

function vehicleLabel(v) {
  const code = v.vehicle_code || v.license_plate || `#${v.id}`;
  const plate = v.license_plate && v.vehicle_code ? ` · ${v.license_plate}` : '';
  return `${code}${plate}`;
}

function formatKm(n) {
  if (n == null || n === '') return '—';
  const x = Number(n);
  if (!Number.isFinite(x)) return '—';
  return x.toLocaleString('es-MX');
}

function toDisplayDate(isoYmd) {
  if (!isoYmd) return '—';
  const s = String(isoYmd).slice(0, 10);
  const [y, m, d] = s.split('-');
  if (!y || !m || !d) return s;
  return `${d}/${m}/${y}`;
}

function todayYmd() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function chunkButtons(buttons, perRow = 1) {
  const rows = [];
  for (let i = 0; i < buttons.length; i += perRow) {
    rows.push(buttons.slice(i, i + perRow));
  }
  return rows;
}

function vehicleListKeyboard(vehicles) {
  const buttons = vehicles.map((v) => ({
    text: vehicleLabel(v).slice(0, 60),
    callback_data: `mant_v_${v.id}`
  }));
  const rows = chunkButtons(buttons, 1);
  rows.push([{ text: '❌ Cancelar', callback_data: 'mant_cancel' }]);
  return { inline_keyboard: rows };
}

function vehicleActionsKeyboard() {
  return {
    inline_keyboard: [
      [
        { text: '🛣️ Solo odómetro', callback_data: 'mant_act_odo' },
        { text: '🔧 Registrar servicio', callback_data: 'mant_act_svc' }
      ],
      [{ text: '❌ Cancelar', callback_data: 'mant_cancel' }]
    ]
  };
}

function serviceItemsKeyboard(items) {
  const buttons = (items || []).slice(0, 20).map((it) => ({
    text: `${STATUS_ICON[it.status] || '⚪'} ${String(it.title || 'Servicio').slice(0, 40)}`,
    callback_data: `mant_si_${it.id}`
  }));
  buttons.push({ text: '✏️ Otro (texto libre)', callback_data: 'mant_si_other' });
  const rows = chunkButtons(buttons, 1);
  rows.push([{ text: '❌ Cancelar', callback_data: 'mant_cancel' }]);
  return { inline_keyboard: rows };
}

function confirmKeyboard() {
  return {
    inline_keyboard: [
      [
        { text: '✅ Guardar', callback_data: 'mant_confirm_yes' },
        { text: '❌ Cancelar', callback_data: 'mant_confirm_no' }
      ]
    ]
  };
}

function buildVehicleSummary(v) {
  const lines = [
    `🚐 *${vehicleLabel(v)}*`,
    `Odómetro: *${formatKm(v.effective_mileage ?? v.current_mileage)} km*`,
    ''
  ];

  const recent = v.recent_maintenance || [];
  lines.push('*Hechos recientes*');
  if (!recent.length) {
    lines.push('_Sin historial reciente_');
  } else {
    for (const m of recent.slice(0, 5)) {
      const tipo = m.maintenance_type || 'Servicio';
      lines.push(
        `• ${toDisplayDate(m.maintenance_date)} — ${tipo} (${formatKm(m.mileage)} km)`
      );
    }
  }

  const items = v.service_items || [];
  lines.push('', '*Servicios programados*');
  if (!items.length) {
    lines.push('_Sin servicios programados_');
  } else {
    const sorted = [...items].sort((a, b) => {
      const rank = { overdue: 4, critical: 3, warning: 2, ok: 1, unknown: 0 };
      return (rank[b.status] || 0) - (rank[a.status] || 0);
    });
    for (const it of sorted.slice(0, 12)) {
      const icon = STATUS_ICON[it.status] || '⚪';
      const label = STATUS_LABEL[it.status] || it.status;
      let extra = '';
      if (it.km_remaining != null) {
        extra =
          it.km_remaining <= 0
            ? ` · vencido ${formatKm(Math.abs(it.km_remaining))} km`
            : ` · faltan ${formatKm(it.km_remaining)} km`;
      } else if (it.days_remaining != null) {
        extra =
          it.days_remaining <= 0
            ? ` · vencido ${Math.abs(it.days_remaining)} días`
            : ` · faltan ${it.days_remaining} días`;
      }
      lines.push(`${icon} *${it.title}* — ${label}${extra}`);
    }
  }

  lines.push('', '¿Qué quieres hacer?');
  return lines.join('\n');
}

async function startMaintenanceWizard(chatId) {
  const vehicles = await fetchFleetOverview();
  if (!vehicles.length) {
    clearSession(chatId);
    return { reply: 'No hay unidades activas en flota.' };
  }

  setSession(chatId, {
    type: 'maintenance',
    step: 'pick_vehicle',
    draft: {},
    vehicles: vehicles.map((v) => ({
      id: v.id,
      vehicle_code: v.vehicle_code,
      license_plate: v.license_plate,
      brand: v.brand,
      model: v.model,
      effective_mileage: v.effective_mileage,
      current_mileage: v.current_mileage,
      service_items: v.service_items || [],
      recent_maintenance: v.recent_maintenance || []
    }))
  });

  return {
    reply: [
      '🔧 *Mantenimiento*',
      '',
      'Elige una unidad:',
      '',
      '_/cancelar para salir_'
    ].join('\n'),
    replyMarkup: vehicleListKeyboard(vehicles)
  };
}

function findVehicleInSession(session, vehicleId) {
  const id = Number(vehicleId);
  return (session.vehicles || []).find((v) => Number(v.id) === id) || null;
}

function buildServiceSummary(draft) {
  const lines = [
    '📋 *Resumen mantenimiento*',
    '',
    `Unidad: *${draft.vehicle_label}*`,
    `Fecha: *${toDisplayDate(draft.maintenance_date)}*`,
    `Odómetro: *${formatKm(draft.mileage)} km*`,
    `Servicio: *${draft.maintenance_type || '—'}*`,
    `Pieza / notas: *${draft.notes || '—'}*`,
    `Taller: *${draft.workshop || '—'}*`,
    `Costo: *${
      draft.cost != null
        ? `$${Number(draft.cost).toLocaleString('es-MX')}`
        : '—'
    }*`,
    '',
    '¿Guardo el registro?',
    'Responde *si* o toca el botón.'
  ];
  return lines.join('\n');
}

async function handleMaintenanceText(chatId, text) {
  const session = getSession(chatId);
  if (!session || session.type !== 'maintenance') return null;

  const raw = String(text || '').trim();
  const lower = raw.toLowerCase();

  if (lower === '/cancelar' || lower === 'cancelar') {
    clearSession(chatId);
    return { reply: 'Cancelado. Escribe /mant cuando quieras.', cancelled: true };
  }

  const { step, draft } = session;

  if (step === 'pick_vehicle') {
    return {
      reply: 'Elige una unidad con los botones, o /cancelar.',
      replyMarkup: vehicleListKeyboard(session.vehicles || [])
    };
  }

  if (step === 'vehicle_menu') {
    return {
      reply: 'Usa los botones: odómetro o registrar servicio.',
      replyMarkup: vehicleActionsKeyboard()
    };
  }

  if (step === 'odo_km') {
    const km = parseInt(raw.replace(/[^\d]/g, ''), 10);
    if (!Number.isFinite(km) || km < 0) {
      return { reply: 'Indica el odómetro en km, ej: `142300`' };
    }
    const prev = draft.current_km;
    if (Number.isFinite(prev) && km < prev) {
      return {
        reply: `El odómetro no puede bajar (actual ${formatKm(prev)}). Intenta de nuevo.`
      };
    }
    clearSession(chatId);
    return {
      reply: `Guardando odómetro *${formatKm(km)} km*…`,
      patchMileage: {
        vehicleId: draft.vehicle_id,
        km,
        date: todayYmd(),
        vehicleLabel: draft.vehicle_label
      },
      done: true
    };
  }

  if (step === 'svc_item_pick') {
    return {
      reply: 'Elige el servicio con los botones, o *Otro*.',
      replyMarkup: serviceItemsKeyboard(draft.service_items || [])
    };
  }

  if (step === 'svc_type') {
    if (raw.length < 2) {
      return { reply: 'Describe qué se hizo, ej: `Cambio de aceite`' };
    }
    draft.maintenance_type = raw;
    draft.service_item_id = null;
    setSession(chatId, { ...session, step: 'svc_km', draft });
    const hint = Number.isFinite(draft.current_km)
      ? `\nActual: *${formatKm(draft.current_km)} km*`
      : '';
    return {
      reply: `Servicio: *${raw}*\n\n🛣️ *Odómetro al servicio*${hint}\n\nEscribe los km, ej: \`142300\``
    };
  }

  if (step === 'svc_km') {
    const km = parseInt(raw.replace(/[^\d]/g, ''), 10);
    if (!Number.isFinite(km) || km < 0) {
      return { reply: 'Indica el odómetro en km, ej: `142300`' };
    }
    draft.mileage = km;
    setSession(chatId, { ...session, step: 'svc_notes', draft });
    return {
      reply: [
        '🔩 *Pieza / detalle*',
        '',
        '¿Qué pieza se compró o detalle del trabajo?',
        'O `-` para omitir.',
        '',
        'Ejemplo: `Filtro de aceite Mann`'
      ].join('\n')
    };
  }

  if (step === 'svc_notes') {
    draft.notes = raw === '-' || lower === 'omitir' || lower === 'no' ? null : raw;
    setSession(chatId, { ...session, step: 'svc_workshop', draft });
    return {
      reply: [
        '🏭 *Taller / lugar*',
        '',
        '¿Dónde se hizo?',
        'O `-` para omitir.',
        '',
        'Ejemplo: `Refaccionaria del Valle`'
      ].join('\n')
    };
  }

  if (step === 'svc_workshop') {
    draft.workshop = raw === '-' || lower === 'omitir' || lower === 'no' ? null : raw;
    setSession(chatId, { ...session, step: 'svc_cost', draft });
    return {
      reply: [
        '💰 *Costo*',
        '',
        'Monto, o `0` / `-` / `no` → sin costo',
        '',
        'Ejemplo: `1850`'
      ].join('\n')
    };
  }

  if (step === 'svc_cost') {
    if (['0', '-', 'no', 'sin', 'n'].includes(lower)) {
      draft.cost = null;
    } else {
      const cost = parseMoney(raw);
      if (cost == null || cost < 0) {
        return { reply: 'Costo no válido. Número (ej. `1850`) o `0` / `-`' };
      }
      draft.cost = cost > 0 ? cost : null;
    }
    draft.maintenance_date = todayYmd();
    setSession(chatId, { ...session, step: 'svc_confirm', draft });
    return {
      reply: buildServiceSummary(draft),
      replyMarkup: confirmKeyboard()
    };
  }

  if (step === 'svc_confirm') {
    if (isAffirmative(raw) || ['crear', 'guardar', 'ok'].includes(lower)) {
      clearSession(chatId);
      return {
        reply: 'Guardando mantenimiento…',
        createMaintenance: { ...draft },
        done: true
      };
    }
    if (isNegative(raw) || lower === 'cancelar') {
      clearSession(chatId);
      return { reply: 'Cancelado. Escribe /mant para otro.', cancelled: true };
    }
    return {
      reply: 'Responde *si* para guardar o *no* para cancelar.',
      replyMarkup: confirmKeyboard()
    };
  }

  clearSession(chatId);
  return { reply: 'Sesión inválida. Escribe /mant otra vez.' };
}

async function handleMaintenanceCallback(chatId, data) {
  const session = getSession(chatId);

  if (data === 'mant_cancel' || data === 'mant_confirm_no') {
    clearSession(chatId);
    return { reply: 'Cancelado. Escribe /mant para otro.', cancelled: true };
  }

  if (!session || session.type !== 'maintenance') {
    // Permitir empezar eligiendo unidad sin sesión previa si se reenvía callback viejo
    if (data.startsWith('mant_v_')) {
      const started = await startMaintenanceWizard(chatId);
      const newSession = getSession(chatId);
      if (!newSession) return started;
      // fall through with new session by re-calling
      return handleMaintenanceCallback(chatId, data);
    }
    return { reply: 'No hay un mantenimiento en curso. Escribe /mant.' };
  }

  if (data.startsWith('mant_v_') && session.step === 'pick_vehicle') {
    const vehicleId = data.replace('mant_v_', '');
    const v = findVehicleInSession(session, vehicleId);
    if (!v) {
      return {
        reply: 'Unidad no encontrada. Elige de la lista.',
        replyMarkup: vehicleListKeyboard(session.vehicles || [])
      };
    }
    const draft = {
      vehicle_id: v.id,
      vehicle_label: vehicleLabel(v),
      current_km: v.effective_mileage ?? v.current_mileage ?? null,
      service_items: v.service_items || []
    };
    setSession(chatId, {
      type: 'maintenance',
      step: 'vehicle_menu',
      draft,
      vehicles: session.vehicles
    });
    return {
      reply: buildVehicleSummary(v),
      replyMarkup: vehicleActionsKeyboard()
    };
  }

  if (data === 'mant_act_odo' && session.step === 'vehicle_menu') {
    setSession(chatId, { ...session, step: 'odo_km' });
    const hint = Number.isFinite(session.draft.current_km)
      ? `\nActual: *${formatKm(session.draft.current_km)} km*`
      : '';
    return {
      reply: `🛣️ *Odómetro* — ${session.draft.vehicle_label}${hint}\n\nEscribe los km actuales, ej: \`142300\``
    };
  }

  if (data === 'mant_act_svc' && session.step === 'vehicle_menu') {
    const items = session.draft.service_items || [];
    if (items.length) {
      setSession(chatId, { ...session, step: 'svc_item_pick' });
      return {
        reply: [
          `🔧 *Registrar servicio* — ${session.draft.vehicle_label}`,
          '',
          'Elige el servicio programado, o *Otro* para texto libre:'
        ].join('\n'),
        replyMarkup: serviceItemsKeyboard(items)
      };
    }
    setSession(chatId, { ...session, step: 'svc_type' });
    return {
      reply: [
        `🔧 *Registrar servicio* — ${session.draft.vehicle_label}`,
        '',
        '¿Qué se le hizo?',
        'Ejemplo: `Cambio de aceite y filtro`'
      ].join('\n')
    };
  }

  if (data.startsWith('mant_si_') && session.step === 'svc_item_pick') {
    const key = data.replace('mant_si_', '');
    if (key === 'other') {
      setSession(chatId, { ...session, step: 'svc_type' });
      return {
        reply: '¿Qué se le hizo?\nEjemplo: `Cambio de aceite y filtro`'
      };
    }
    const itemId = parseInt(key, 10);
    const item = (session.draft.service_items || []).find((it) => Number(it.id) === itemId);
    if (!item) {
      return {
        reply: 'Servicio no encontrado. Elige de la lista.',
        replyMarkup: serviceItemsKeyboard(session.draft.service_items || [])
      };
    }
    session.draft.service_item_id = item.id;
    session.draft.maintenance_type = item.title;
    session.draft.interval_km = item.interval_km || null;
    setSession(chatId, { ...session, step: 'svc_km', draft: session.draft });
    const hint = Number.isFinite(session.draft.current_km)
      ? `\nActual: *${formatKm(session.draft.current_km)} km*`
      : '';
    return {
      reply: `Servicio: *${item.title}*\n\n🛣️ *Odómetro al servicio*${hint}\n\nEscribe los km, ej: \`142300\``
    };
  }

  if (data === 'mant_confirm_yes' && session.step === 'svc_confirm') {
    const draft = session.draft;
    clearSession(chatId);
    return {
      reply: 'Guardando mantenimiento…',
      createMaintenance: { ...draft },
      done: true
    };
  }

  return { reply: 'Opción no válida. Escribe /mant para empezar de nuevo.' };
}

function hasActiveMaintenanceWizard(chatId) {
  const s = getSession(chatId);
  return Boolean(s && s.type === 'maintenance');
}

module.exports = {
  startMaintenanceWizard,
  handleMaintenanceText,
  handleMaintenanceCallback,
  hasActiveMaintenanceWizard
};
