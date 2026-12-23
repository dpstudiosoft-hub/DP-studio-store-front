/**
 * Recursive error unwrapper preventing React #31 ("Objects are not valid as a React child")
 * when upstream APIs (e.g., Google GenAI, PostgREST, fetch wrappers) return JSON objects
 * or JSON-encoded strings inside Error.message.
 */
export function toReadableErrorMessage(
  input: unknown,
  fallback = 'An unexpected error occurred. Please try again.'
): string {
  const seen = new WeakSet<object>();

  const unwrap = (val: unknown, depth: number): string => {
    if (depth > 5 || val === null || val === undefined) return '';
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (!trimmed) return '';
      if (
        (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
        (trimmed.startsWith('[') && trimmed.endsWith(']'))
      ) {
        try {
          const parsed = JSON.parse(trimmed) as unknown;
          const nested = unwrap(parsed, depth + 1);
          if (nested) return nested;
        } catch {
          // Return original plain string
        }
      }
      return trimmed;
    }
    if (typeof val === 'number' || typeof val === 'boolean') {
      return String(val);
    }
    if (typeof val === 'object') {
      const obj = val as Record<string, unknown>;
      if (seen.has(obj)) return '';
      seen.add(obj);

      if (val instanceof Error) {
        const fromMsg = unwrap(val.message, depth + 1);
        if (fromMsg) return fromMsg;
        if (val.name && val.name !== 'Error') return val.name;
      }

      if (Array.isArray(obj)) {
        const parts = obj
          .map((item) => unwrap(item, depth + 1))
          .filter(Boolean)
          .slice(0, 3);
        return parts.join(' · ');
      }

      for (const key of ['error', 'message', 'detail', 'details', 'reason', 'hint', 'msg']) {
        if (key in obj && obj[key] !== undefined && obj[key] !== null) {
          const extracted = unwrap(obj[key], depth + 1);
          if (extracted) {
            const code =
              typeof obj.code === 'string' || typeof obj.code === 'number'
                ? String(obj.code)
                : '';
            if (code && !extracted.includes(code)) {
              return `${extracted} (${code})`;
            }
            return extracted;
          }
        }
      }

      const code =
        typeof obj.code === 'string' || typeof obj.code === 'number' ? String(obj.code) : '';
      const status =
        typeof obj.status === 'string' || typeof obj.status === 'number'
          ? String(obj.status)
          : '';
      if (code || status) {
        return [code, status].filter(Boolean).join(' — ');
      }

      try {
        const serialized = JSON.stringify(obj);
        if (serialized && serialized !== '{}') {
          return serialized.slice(0, 240);
        }
      } catch {
        return '';
      }
    }
    return '';
  };

  return unwrap(input, 0) || fallback;
}
