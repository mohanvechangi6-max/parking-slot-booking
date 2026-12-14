export const parkingTypes = [
  { value: 'open_air', label: 'Open-air' },
  { value: 'covered', label: 'Covered' },
  { value: 'multi_storey', label: 'Multi-storey' },
  { value: 'valet', label: 'Valet' },
];

export const parkingTypeLabel = (value) => value
  ? parkingTypes.find((type) => type.value === value)?.label || value
  : 'Not specified';
