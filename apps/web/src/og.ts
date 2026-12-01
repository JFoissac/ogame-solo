/**
 * Aperçu social : rend absolues les URLs og:image / twitter:image.
 *
 * L'origine vient de `VITE_PUBLIC_ORIGIN` quand elle est fournie au build
 * (même valeur que PUBLIC_ORIGIN côté serveur) ; sinon on retombe sur l'origine
 * courante. Aucune URL de VPS n'est codée en dur ici.
 */
export function applySocialPreview(): void {
  const configured = (import.meta.env['VITE_PUBLIC_ORIGIN'] as string | undefined)?.trim();
  const origin = configured !== undefined && configured.length > 0 ? configured.replace(/\/+$/, '') : window.location.origin;
  const image = `${origin}/og-preview.jpg`;
  for (const meta of document.querySelectorAll('meta[property="og:image"], meta[name="twitter:image"]')) {
    meta.setAttribute('content', image);
  }
}
