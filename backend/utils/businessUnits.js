/** Unidades de atribución (no son cuentas bancarias). */
const BUSINESS_UNITS = [
  { value: 'GENERAL', label: 'General' },
  { value: 'IMSS', label: 'IMSS' },
  { value: 'IVA', label: 'IVA' },
  { value: 'TRANSIT_2018', label: 'Transit 2018' },
  { value: 'SPRINTER_2026', label: 'Sprinter 2026' },
  { value: 'CRAFTER 2024', label: 'Crafter 2024' },
  { value: 'CRAFTER 2025', label: 'Crafter 2025' },
  { value: 'STAREX 2019', label: 'Starex 2019' },
  { value: 'SUBURBAN_2022', label: 'Suburban 2022' },
  { value: 'NOMINA', label: 'Nómina' },
  { value: 'SIN ASIGNAR', label: 'Sin asignar' }
];

const VEHICLE_CODE_TO_UNIT = {
  'TRANSIT-2018': 'TRANSIT_2018',
  TRANSIT_2018: 'TRANSIT_2018',
  'SPRINTER-2026': 'SPRINTER_2026',
  SPRINTER_2026: 'SPRINTER_2026',
  'CRAFTER-2024': 'CRAFTER 2024',
  'CRAFTER 2024': 'CRAFTER 2024',
  'CRAFTER-2025': 'CRAFTER 2025',
  'CRAFTER 2025': 'CRAFTER 2025',
  'STAREX-2019': 'STAREX 2019',
  'STAREX 2019': 'STAREX 2019',
  'SUBURBAN-2022': 'SUBURBAN_2022',
  SUBURBAN_2022: 'SUBURBAN_2022',
  'HIACE-2018': 'GENERAL'
};

function normalizeBusinessUnit(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const upper = s.toUpperCase().replace(/-/g, ' ');
  for (const u of BUSINESS_UNITS) {
    if (u.value.toUpperCase() === s.toUpperCase()) return u.value;
    if (u.label.toUpperCase() === s.toUpperCase()) return u.value;
  }
  if (VEHICLE_CODE_TO_UNIT[s] || VEHICLE_CODE_TO_UNIT[s.toUpperCase()]) {
    return VEHICLE_CODE_TO_UNIT[s] || VEHICLE_CODE_TO_UNIT[s.toUpperCase()];
  }
  const compact = s.toUpperCase().replace(/[\s-]+/g, '_');
  if (compact.includes('TRANSIT')) return 'TRANSIT_2018';
  if (compact.includes('SPRINTER')) return 'SPRINTER_2026';
  if (compact.includes('CRAFTER') && compact.includes('2025')) return 'CRAFTER 2025';
  if (compact.includes('CRAFTER') && compact.includes('2024')) return 'CRAFTER 2024';
  if (compact.includes('STAREX')) return 'STAREX 2019';
  if (compact.includes('SUBURBAN')) return 'SUBURBAN_2022';
  if (compact.includes('IMSS')) return 'IMSS';
  if (compact === 'IVA') return 'IVA';
  if (compact.includes('NOMINA')) return 'NOMINA';
  if (upper === 'GENERAL') return 'GENERAL';
  return s;
}

function vehicleCodeToBusinessUnit(code) {
  return normalizeBusinessUnit(code);
}

module.exports = {
  BUSINESS_UNITS,
  normalizeBusinessUnit,
  vehicleCodeToBusinessUnit
};
