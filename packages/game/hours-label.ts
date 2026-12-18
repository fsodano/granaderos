// Player-facing hour amounts can carry the fraction of the hour a wait
// actually advanced before an attention notice stopped it.
export const hoursLabel = (value: number): string =>
  (Math.round(value * 100) / 100).toLocaleString('es-AR', { maximumFractionDigits: 2 });
