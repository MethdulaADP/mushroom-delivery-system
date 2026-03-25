type UnknownRecord = Record<string, unknown>;

function isPlainObject(value: unknown): value is UnknownRecord {
  if (!value || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Firestore does NOT allow `undefined` values anywhere (even nested).
 * This removes undefined keys recursively and filters undefined items in arrays.
 */
export function sanitizeForFirestore<T>(value: T): T {
  if (value === undefined) {
    // Caller should omit this key; returning as-is for non-object roots.
    return value;
  }

  if (Array.isArray(value)) {
    const sanitized = value
      .map(v => sanitizeForFirestore(v))
      .filter(v => v !== undefined);
    return sanitized as unknown as T;
  }

  if (isPlainObject(value)) {
    const out: UnknownRecord = {};
    for (const [key, val] of Object.entries(value)) {
      const next = sanitizeForFirestore(val);
      if (next !== undefined) out[key] = next;
    }
    return out as T;
  }

  // Timestamp, Date, etc. are treated as atomic.
  return value;
}
