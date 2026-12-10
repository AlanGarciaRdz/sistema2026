const express = require('express');
const router = express.Router();
const { botAuth } = require('../middleware/botAuth');
const {
  postBotContract,
  postTelegramWebhook,
  getBotHelp
} = require('../controllers/botController');

router.use(botAuth);

router.get('/help', getBotHelp);
router.post('/contract', postBotContract);
router.post('/telegram/webhook', postTelegramWebhook);

module.exports = router;
