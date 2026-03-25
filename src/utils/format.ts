export type FormatNumberOptions = {
  decimals?: number;
};

export function formatNumber(value: number, options: FormatNumberOptions = {}): string {
  const decimals = typeof options.decimals === 'number' ? options.decimals : 0;
  const n = Number(value);
  const safe = Number.isFinite(n) ? n : 0;

  try {
    return new Intl.NumberFormat(undefined, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(safe);
  } catch {
    // Very old JS runtimes fallback.
    const fixed = safe.toFixed(decimals);
    const parts = fixed.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return parts.join('.');
  }
}

export function formatCurrency(value: number, decimals: number = 2): string {
  return `Rs ${formatNumber(value, { decimals })}`;
}
