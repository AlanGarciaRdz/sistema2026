/**
 * Polling de Telegram (ideal en local o si aún no hay webhook HTTPS).
 * Uso: npm run bot:telegram
 */
require('dotenv').config({
  path: process.env.NODE_ENV === 'production' ? '.env.production' : '.env'
});

const {
  handleTelegramText,
  handleTelegramCallback
} = require('../controllers/botController');

const token = process.env.TELEGRAM_BOT_TOKEN;
if (!token) {
  console.error('Falta TELEGRAM_BOT_TOKEN en .env');
  process.exit(1);
}

const API = `https://api.telegram.org/bot${token}`;
let offset = 0;

async function getUpdates() {
  const url = `${API}/getUpdates?timeout=30&offset=${offset}`;
  const res = await fetch(url);
  const data = await res.json();
  if (!data.ok) {
    console.error('getUpdates error:', data);
    return [];
  }
  return data.result || [];
}

async function loop() {
  console.log('Telegram bot (polling) activo. Escribe /contrato, /viajes, /choferes, /ingreso, /egreso, /transferencia, /caja, /grupos, /unidad o /ayuda.');
  if (!process.env.TELEGRAM_ALLOWED_USER_IDS) {
    console.warn(
      'AVISO: TELEGRAM_ALLOWED_USER_IDS vacío — cualquier usuario del bot puede crear contratos.'
    );
  }

  try {
    await fetch(`${API}/deleteWebhook`);
  } catch {
    /* ignore */
  }

  for (;;) {
    try {
      const updates = await getUpdates();
      for (const update of updates) {
        offset = update.update_id + 1;
        if (update.callback_query) {
          const cq = update.callback_query;
          console.log(`[TG] callback ${cq.from?.id}: ${cq.data}`);
          await handleTelegramCallback(cq);
          continue;
        }
        const message = update.message || update.edited_message;
        if (message?.text) {
          console.log(
            `[TG] ${message.from?.id} ${message.from?.username || ''}: ${message.text.slice(0, 80)}`
          );
          await handleTelegramText(message);
        }
      }
    } catch (err) {
      console.error('Polling error:', err.message);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

loop().catch((err) => {
  console.error(err);
  process.exit(1);
});
