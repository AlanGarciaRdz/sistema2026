/** Sesiones en memoria del asistente Telegram (por chat_id). */
const sessions = new Map();

function getSession(chatId) {
  return sessions.get(String(chatId)) || null;
}

function setSession(chatId, data) {
  sessions.set(String(chatId), { ...data, updatedAt: Date.now() });
}

function clearSession(chatId) {
  sessions.delete(String(chatId));
}

module.exports = { getSession, setSession, clearSession };
