import { EscPosBuilder } from './EscPosBuilder';

type FooterVariant = 'preview' | 'escpos';

/**
 * Centralized receipt footer content.
 * Keep the footer defined in ONE place; formatting functions adapt it for preview vs ESC/POS.
 * Minimal footer for compact receipts.
 */
const FOOTER_LINES: string[] = [
  'Onix Solutions | 0717703304',
];

const normalizeForEscPos = (value: string) =>
  // Replace characters that many cheap printers cannot render in default codepages.
  String(value || '').replace(/–/g, '-');

export function buildReceiptFooterText(options?: {
  cols?: number;
  variant?: FooterVariant;
}): string {
  const cols = options?.cols ?? EscPosBuilder.COLS_58MM;
  const variant: FooterVariant = options?.variant ?? 'preview';

  const lines = FOOTER_LINES.map(line => {
    if (!line) return '';
    const raw = variant === 'escpos' ? normalizeForEscPos(line) : line;
    const safe = variant === 'escpos' ? EscPosBuilder.sanitizeAscii(raw) : raw;
    // Center the footer for compact receipts.
    return EscPosBuilder.padCenter(safe, cols);
  });

  return lines.join('\n');
}
