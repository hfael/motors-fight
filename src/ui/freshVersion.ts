import { APP } from './app';

/**
 * Recharge la page si une version plus récente du jeu est en ligne.
 * Le navigateur garde l'ancienne page plusieurs minutes : sans cela, un joueur ne voit pas les nouveautés.
 */
export async function reloadIfStale(): Promise<void> {
  // L'application contient sa propre version, mise à jour par le Play Store.
  if (import.meta.env.DEV || APP) return;
  const params = new URLSearchParams(location.search);
  try {
    const page = await (await fetch(`${import.meta.env.BASE_URL}index.html?t=${Date.now()}`, { cache: 'no-store' })).text();
    const latest = page.match(/assets\/index-[\w-]+\.js/)?.[0];
    if (!latest || document.querySelector(`script[src*="${latest}"]`)) return;
    // Une seule tentative par version, pour ne jamais recharger en boucle.
    if (sessionStorage.getItem('motors-fight.update') === latest) return;
    sessionStorage.setItem('motors-fight.update', latest);
    params.set('v', latest.slice(13, -3));
    location.replace(`${location.pathname}?${params}`);
  } catch {
    // Hors ligne ou stockage bloqué : on garde la version chargée.
  }
}
