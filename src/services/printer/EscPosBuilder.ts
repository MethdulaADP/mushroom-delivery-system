import { Buffer } from 'buffer';

export type EscPosAlign = 'left' | 'center' | 'right';

/**
 * ESC/POS builder for 58mm printers.
 * Key decisions:
 * - Assume 32 columns per line (common 58mm setting).
 * - Use standard ESC/POS commands only (no brand-specific extensions).
 * - Use ASCII encoding by default for maximum compatibility across cheap printers.
 */
export class EscPosBuilder {
  static readonly COLS_58MM = 32;

  private chunks: Buffer[] = [];

  reset(): this {
    this.chunks = [];
    return this;
  }

  /** ESC @ (Initialize) */
  init(): this {
    this.chunks.push(Buffer.from([0x1b, 0x40]));
    return this;
  }

  /** ESC a n (Align: 0 left, 1 center, 2 right) */
  align(mode: EscPosAlign): this {
    const n = mode === 'center' ? 1 : mode === 'right' ? 2 : 0;
    this.chunks.push(Buffer.from([0x1b, 0x61, n]));
    return this;
  }

  /** ESC E n (Bold on/off) */
  bold(enabled: boolean): this {
    this.chunks.push(Buffer.from([0x1b, 0x45, enabled ? 1 : 0]));
    return this;
  }

  /** ESC 3 n - Set line spacing to n/180 inch. Default is ~30. Use smaller for compact receipts. */
  lineSpacing(n: number = 24): this {
    this.chunks.push(Buffer.from([0x1b, 0x33, Math.max(0, Math.min(255, n))]));
    return this;
  }

  /** LF */
  newline(count: number = 1): this {
    const n = Math.max(1, Math.floor(count));
    this.chunks.push(Buffer.from('\n'.repeat(n), 'ascii'));
    return this;
  }

  /** Adds raw text (ASCII) */
  text(value: string): this {
    const safe = EscPosBuilder.sanitizeAscii(value);
    this.chunks.push(Buffer.from(safe, 'ascii'));
    return this;
  }

  /** Convenience: text + newline */
  line(value: string = ''): this {
    this.text(value);
    this.newline(1);
    return this;
  }

  /** Horizontal rule */
  hr(char: string = '-'): this {
    const c = (char || '-').slice(0, 1);
    this.line(c.repeat(EscPosBuilder.COLS_58MM));
    return this;
  }

  /**
   * Cut paper (if supported). Many cheap printers ignore this safely.
   * GS V 66 0 = partial cut.
   */
  cut(): this {
    this.chunks.push(Buffer.from([0x1d, 0x56, 0x42, 0x00]));
    return this;
  }

  /** Build final bytes */
  build(): Buffer {
    return Buffer.concat(this.chunks);
  }

  // ---- Formatting helpers (32 columns) ----

  static sanitizeAscii(value: string): string {
    // Replace non-ascii with '?' to avoid printers choking on UTF-8.
    return String(value ?? '')
      .replace(/[\r]/g, '')
      .replace(/[^\x09\x0A\x0D\x20-\x7E]/g, '?');
  }

  static wrapText(text: string, width: number): string[] {
    const safe = String(text ?? '').trim();
    if (!safe) return [''];

    const words = safe.split(/\s+/g);
    const lines: string[] = [];
    let line = '';

    for (const word of words) {
      if (!line) {
        line = word;
        continue;
      }

      if ((line + ' ' + word).length <= width) {
        line = line + ' ' + word;
      } else {
        lines.push(line);
        line = word;
      }
    }

    if (line) lines.push(line);

    // Hard wrap any overlong segments (e.g. a long invoice number)
    const hardWrapped: string[] = [];
    for (const l of lines) {
      if (l.length <= width) {
        hardWrapped.push(l);
        continue;
      }
      for (let i = 0; i < l.length; i += width) {
        hardWrapped.push(l.slice(i, i + width));
      }
    }

    return hardWrapped.length ? hardWrapped : [''];
  }

  static padRight(text: string, width: number): string {
    const t = String(text ?? '');
    if (t.length >= width) return t.slice(0, width);
    return t + ' '.repeat(width - t.length);
  }

  static padLeft(text: string, width: number): string {
    const t = String(text ?? '');
    if (t.length >= width) return t.slice(0, width);
    return ' '.repeat(width - t.length) + t;
  }

  static padCenter(text: string, width: number): string {
    const t = String(text ?? '');
    if (t.length >= width) return t.slice(0, width);
    const left = Math.floor((width - t.length) / 2);
    const right = width - t.length - left;
    return ' '.repeat(left) + t + ' '.repeat(right);
  }

  /** Compose a 2-column row where right column is right-aligned */
  static columns(left: string, right: string, width: number): string {
    const r = String(right ?? '');
    const maxLeft = Math.max(0, width - r.length - 1);
    const lRaw = String(left ?? '');
    const l = lRaw.length > maxLeft ? lRaw.slice(0, maxLeft) : lRaw;
    const spaces = ' '.repeat(Math.max(1, width - l.length - r.length));
    return l + spaces + r;
  }
}
