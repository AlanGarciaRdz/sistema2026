/**
 * Auth para rutas /api/bot/*
 * Header: X-Bot-Key: <BOT_API_KEY>
 * Telegram webhook puede omitir la key si trae el secret token de Telegram.
 */
function botAuth(req, res, next) {
  const expected = String(process.env.BOT_API_KEY || '').trim();
  if (!expected) {
    return res.status(503).json({
      success: false,
      error: 'BOT_API_KEY no configurada en el servidor'
    });
  }

  const headerKey = String(req.headers['x-bot-key'] || '').trim();
  const telegramSecret = String(req.headers['x-telegram-bot-api-secret-token'] || '').trim();
  const expectedTelegramSecret = String(process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();

  if (headerKey && headerKey === expected) {
    return next();
  }
  if (
    expectedTelegramSecret &&
    telegramSecret &&
    telegramSecret === expectedTelegramSecret
  ) {
    return next();
  }

  return res.status(401).json({ success: false, error: 'No autorizado (bot)' });
}

module.exports = { botAuth };
