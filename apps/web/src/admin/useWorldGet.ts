import { useCallback, useEffect, useState } from 'react';

/** GET en lecture seule d'une ou plusieurs sous-routes du monde. L'onglet est remonté (key) au changement de monde. */
export function useWorldGet<T>(slug: string, load: (base: string) => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const run = useCallback(() => {
    load(`/api/admin/worlds/${encodeURIComponent(slug)}`).then((value) => {
      setData(value);
      setError(null);
    }, setError);
  }, [slug, load]);
  useEffect(run, [run]);
  return { data, error, retry: run };
}
