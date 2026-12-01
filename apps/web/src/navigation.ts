/** Hash de route en conservant la query string quand on reste sur la même route. */
export function routeHash(route: string, currentHash: string): string {
  const prefix = `#/${route}`;
  const query = currentHash.startsWith(`${prefix}?`) ? currentHash.slice(prefix.length) : '';
  return `${prefix}${query}`;
}
