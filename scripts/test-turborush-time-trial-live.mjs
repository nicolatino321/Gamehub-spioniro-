import { readFile } from 'node:fs/promises';

const envSource = await readFile(new URL('../env.js', import.meta.url), 'utf8');
const url = [...envSource.matchAll(/SUPABASE_URL:\s*"([^"]+)"/g)].at(-1)?.[1];
const key = [...envSource.matchAll(/SUPABASE_ANON_KEY:\s*"([^"]+)"/g)].at(-1)?.[1];
if (!url || !key) throw new Error('Aktive Supabase-Konfiguration fehlt in env.js.');

for (const type of ['daily', 'three_hour', 'weekly']) {
  const response = await fetch(`${url}/rest/v1/rpc/turborush_time_trial_leaderboard`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ p_period_type: type, p_limit: 10 }),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`${type}: ${response.status} ${JSON.stringify(body)}`);
  if (!Array.isArray(body)) throw new Error(`${type}: Bestenliste liefert keine Liste.`);
  if (body.length && !Object.prototype.hasOwnProperty.call(body[0], 'ghost_data')) {
    throw new Error(`${type}: Live-Datenbank braucht noch das Ghost-Data-Schema-Update.`);
  }
}

console.log('Live-Time-Trial-Bestenlisten erreichbar: Daily, 3 Stunden und 7 Tage.');
