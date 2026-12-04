/** Offline-Unterstützung. Nur im Produktions-Build, damit der Dev-Server nicht aus dem Cache liefert. */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {
      // Ohne Service Worker läuft die App trotzdem, nur nicht offline.
    });
  });
}
