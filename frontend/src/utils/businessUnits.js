export const BUSINESS_UNITS = [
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

export const BUSINESS_UNIT_OPTIONS = BUSINESS_UNITS.map((u) => ({
  value: u.value,
  label: u.label
}));

export function unitFromContract(contract) {
  if (!contract) return '';
  let notes = {};
  try {
    notes =
      typeof contract.notes === 'string'
        ? JSON.parse(contract.notes || '{}')
        : contract.notes || {};
  } catch {
    notes = {};
  }
  return (
    vehicleToBusinessUnit(notes.vehicle) ||
    vehicleToBusinessUnit({
      vehicle_code: contract.vehicle_name,
      license_plate: contract.vehicle_name
    }) ||
    ''
  );
}

export function vehicleToBusinessUnit(vehicle) {
  const raw = String(
    vehicle?.vehicle_code || vehicle?.business_unit || vehicle?.license_plate || ''
  )
    .trim()
    .toUpperCase();
  if (!raw) return '';
  if (raw.includes('TRANSIT')) return 'TRANSIT_2018';
  if (raw.includes('SPRINTER')) return 'SPRINTER_2026';
  if (raw.includes('CRAFTER') && raw.includes('2025')) return 'CRAFTER 2025';
  if (raw.includes('CRAFTER')) return 'CRAFTER 2024';
  if (raw.includes('STAREX')) return 'STAREX 2019';
  if (raw.includes('SUBURBAN')) return 'SUBURBAN_2022';
  return '';
}
