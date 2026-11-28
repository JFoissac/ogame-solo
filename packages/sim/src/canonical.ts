/**
 * Sérialisation canonique : clés d'objet triées, nombres entiers, tableaux dans
 * leur ordre. Sert au hash d'état et aux comparaisons de tests.
 */

export function canonical(value: unknown): string {
  return write(value);
}

function write(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`canonical: nombre non fini ${value}`);
    if (!Number.isInteger(value)) throw new Error(`canonical: nombre non entier ${value}`);
    return Object.is(value, -0) ? '0' : String(value);
  }
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => write(item)).join(',')}]`;
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort();
    const parts = keys.map((key) => `${JSON.stringify(key)}:${write(record[key])}`);
    return `{${parts.join(',')}}`;
  }
  throw new Error(`canonical: type non sérialisable ${typeof value}`);
}
