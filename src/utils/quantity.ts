export type QuantityBreakdown = Record<string, number>;

function isNearlyInteger(value: number) {
  return Number.isFinite(value) && Math.abs(value - Math.round(value)) < 1e-9;
}

/**
 * Normalize units to a consistent internal key.
 * This does NOT convert between units; it only canonicalizes spelling.
 */
export function normalizeUnit(unit?: string): string {
  const u = (unit ?? '').trim().toLowerCase();
  if (!u) return 'unit';

  if (u === 'kg' || u === 'kgs' || u === 'kilogram' || u === 'kilograms') return 'kg';
  if (u === 'box' || u === 'boxes') return 'box';
  if (u === 'packet' || u === 'packets' || u === 'pkt' || u === 'pkts') return 'packet';

  return u;
}

export function formatUnit(unitKey: string, quantity?: number): string {
  const unit = normalizeUnit(unitKey);
  if (unit === 'kg') return 'kg';

  const qty = quantity ?? 0;
  const plural = Math.abs(qty) !== 1;

  if (unit === 'box') return plural ? 'boxes' : 'box';
  if (unit === 'packet') return plural ? 'packets' : 'packet';
  if (unit === 'unit') return plural ? 'units' : 'unit';

  // For any custom/unknown unit string, don't try to pluralize.
  return unitKey;
}

export function formatQuantity(quantity: number, unitKey?: string): string {
  const unit = normalizeUnit(unitKey);
  if (!Number.isFinite(quantity)) return '0';

  if (unit !== 'kg' && isNearlyInteger(quantity)) return String(Math.round(quantity));
  return quantity.toFixed(1);
}

export function addToBreakdown(breakdown: QuantityBreakdown, quantity: number, unitKey?: string) {
  const unit = normalizeUnit(unitKey);
  const qty = Number.isFinite(quantity) ? quantity : 0;
  if (!breakdown[unit]) breakdown[unit] = 0;
  breakdown[unit] += qty;
}

export function formatBreakdown(breakdown: QuantityBreakdown): string {
  const entries = Object.entries(breakdown)
    .filter(([, qty]) => Number.isFinite(qty) && Math.abs(qty) > 1e-9);

  if (entries.length === 0) return '0';

  const order = ['kg', 'packet', 'box', 'unit'];
  entries.sort((a, b) => {
    const [ua] = a;
    const [ub] = b;
    const ia = order.indexOf(ua);
    const ib = order.indexOf(ub);
    if (ia !== -1 || ib !== -1) return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    return ua.localeCompare(ub);
  });

  return entries
    .map(([unit, qty]) => `${formatQuantity(qty, unit)} ${formatUnit(unit, qty)}`)
    .join(' · ');
}
