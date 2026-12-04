// yountis.de hat keinen eigenen Offline-Speicher. Falls unter dieser Domain früher der
// Spioniro-Service-Worker registriert wurde, ersetzt ihn diese Datei: Speicher leeren,
// abmelden, offene Seiten neu laden.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) await caches.delete(key);
  await self.registration.unregister();
  for (const client of await self.clients.matchAll({ type: 'window' })) client.navigate(client.url);
})()));
