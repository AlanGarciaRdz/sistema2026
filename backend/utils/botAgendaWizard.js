const { getSession, setSession, clearSession } = require('./botSessions');
const {
  nextFiveDaysRange,
  payrollWeekRange,
  currentWeekRange,
  parseDateRangeText,
  formatTripsRange,
  formatDriversRange,
  driversMenuKeyboard,
  addDaysYmd
} = require('./botAgendaApi');

function hasActiveAgendaWizard(chatId) {
  const session = getSession(chatId);
  return Boolean(session && (session.type === 'agenda' || session.type === 'drivers'));
}

async function startTripsAgenda(chatId, range = nextFiveDaysRange()) {
  const formatted = await formatTripsRange(range.start, range.end);
  setSession(chatId, {
    type: 'agenda',
    step: 'shown',
    start: range.start,
    end: range.end
  });
  return formatted;
}

async function startDriversMenu(chatId) {
  setSession(chatId, { type: 'drivers', step: 'menu' });
  return {
    reply: [
      '👷 *Trabajo de choferes*',
      '',
      'Elige una opción:',
      '• *Nómina semana pasada*: lunes a domingo ya cerrado',
      '• *Carga de esta semana*: lunes de esta semana hasta hoy'
    ].join('\n'),
    replyMarkup: driversMenuKeyboard()
  };
}

async function showDriversPayroll(chatId) {
  const range = payrollWeekRange();
  const formatted = await formatDriversRange(
    range.start,
    range.end,
    'Nómina semana pasada'
  );
  setSession(chatId, {
    type: 'drivers',
    step: 'shown',
    start: range.start,
    end: range.end
  });
  return formatted;
}

async function showDriversCurrentWeek(chatId) {
  const range = currentWeekRange();
  const formatted = await formatDriversRange(
    range.start,
    range.end,
    'Carga de esta semana'
  );
  setSession(chatId, {
    type: 'drivers',
    step: 'shown',
    start: range.start,
    end: range.end
  });
  return formatted;
}

async function handleAgendaText(chatId, text) {
  const session = getSession(chatId);
  if (!session || (session.type !== 'agenda' && session.type !== 'drivers')) {
    return { reply: 'No hay consulta activa. Escribe /viajes o /choferes.' };
  }

  const parsed = parseDateRangeText(text);
  if (session.step !== 'await_range' && !parsed.ok) {
    return {
      reply:
        session.type === 'agenda'
          ? 'Usa los botones para ver más días o elegir un rango. /viajes para empezar de nuevo.'
          : 'Usa los botones de choferes. /choferes para empezar de nuevo.'
    };
  }
  if (!parsed.ok) {
    return { reply: `❌ ${parsed.error}` };
  }

  if (session.type === 'agenda') {
    return startTripsAgenda(chatId, parsed);
  }

  const formatted = await formatDriversRange(
    parsed.start,
    parsed.end,
    'Trabajo de choferes'
  );
  setSession(chatId, {
    type: 'drivers',
    step: 'shown',
    start: parsed.start,
    end: parsed.end
  });
  return formatted;
}

async function handleAgendaCallback(chatId, data) {
  if (data === 'agenda_range') {
    const session = getSession(chatId) || {};
    setSession(chatId, {
      type: 'agenda',
      step: 'await_range',
      start: session.start || null,
      end: session.end || null
    });
    return {
      reply: 'Escribe el rango. Ejemplo: `28/12 al 05/01`'
    };
  }

  if (String(data).startsWith('agenda_more_')) {
    const prevEnd = String(data).slice('agenda_more_'.length);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(prevEnd)) {
      return startTripsAgenda(chatId);
    }
    const start = addDaysYmd(prevEnd, 1);
    const end = addDaysYmd(start, 4);
    return startTripsAgenda(chatId, { start, end });
  }

  if (data === 'drivers_payroll') return showDriversPayroll(chatId);
  if (data === 'drivers_week') return showDriversCurrentWeek(chatId);
  if (data === 'drivers_range') {
    setSession(chatId, { type: 'drivers', step: 'await_range' });
    return { reply: 'Escribe el rango. Ejemplo: `14/12 al 20/12`' };
  }
  if (data === 'drivers_menu') return startDriversMenu(chatId);

  return { reply: 'Opción no válida. Escribe /viajes o /choferes.' };
}

function isAgendaCallback(data) {
  const value = String(data || '');
  return (
    value === 'agenda_range' ||
    value.startsWith('agenda_more_') ||
    value.startsWith('drivers_')
  );
}

module.exports = {
  hasActiveAgendaWizard,
  startTripsAgenda,
  startDriversMenu,
  handleAgendaText,
  handleAgendaCallback,
  isAgendaCallback,
  clearSession
};
