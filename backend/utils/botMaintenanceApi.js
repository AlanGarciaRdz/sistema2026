/**
 * Adaptador del bot a la API de mantenimiento existente (sin cambiar controladores).
 */
const {
  getFleetOverview,
  updateVehicleMileage
} = require('../controllers/fleetMaintenanceController');
const { createMaintenance } = require('../controllers/maintenanceController');

function runHandler(handler, { params = {}, body = {}, query = {} } = {}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const req = { params, body, query };
    const res = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(data) {
        if (settled) return this;
        settled = true;
        const code = this.statusCode || 200;
        if (code >= 400) {
          const err = new Error((data && data.error) || 'Error en API de mantenimiento');
          err.status = code;
          err.data = data;
          reject(err);
        } else {
          resolve(data);
        }
        return this;
      }
    };

    Promise.resolve(handler(req, res)).catch((err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });
}

async function fetchFleetOverview() {
  const data = await runHandler(getFleetOverview);
  return data?.data?.vehicles || [];
}

async function patchVehicleMileage(vehicleId, currentMileage, currentMileageAt) {
  return runHandler(updateVehicleMileage, {
    params: { vehicleId: String(vehicleId) },
    body: {
      current_mileage: currentMileage,
      current_mileage_at: currentMileageAt || new Date().toISOString().slice(0, 10)
    }
  });
}

async function postMaintenance(payload) {
  return runHandler(createMaintenance, { body: payload });
}

module.exports = {
  fetchFleetOverview,
  patchVehicleMileage,
  postMaintenance
};
