const express = require('express');
const router = express.Router();
const { getUnitReport, getCompanyReport, getDriverReport } = require('../controllers/reportsController');

router.get('/unit', getUnitReport);
router.get('/company', getCompanyReport);
router.get('/driver', getDriverReport);

module.exports = router;
