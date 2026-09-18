import { readFile } from 'node:fs/promises';

const envSource = await readFile(new URL('../env.js', import.meta.url), 'utf8');
const urls = [...envSource.matchAll(/SUPABASE_URL:\s*"([^"]+)"/g)].map(match => match[1]);
const keys = [...envSource.matchAll(/SUPABASE_ANON_KEY:\s*"([^"]+)"/g)].map(match => match[1]);
const url = urls.at(-1);
const key = keys.at(-1);
if (!url || !key) throw new Error('Aktive Supabase-Konfiguration fehlt in env.js.');

async function expectProtectedRpc(name, params) {
  const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  const body = await response.json().catch(() => ({}));
  if (response.ok) throw new Error(`${name} akzeptierte unerwartet den Testaccount.`);
  const description = `${response.status} ${body.code || ''} ${body.message || JSON.stringify(body)}`;
  if (/could not find|schema cache|pgrst202/i.test(description)) {
    throw new Error(`${name} fehlt noch im Live-Schema: ${description}`);
  }
  return body.message;
}

const credentials = { p_username: '__codex_e2ee_missing_account__', p_code: 'ZZZZ' };
const keyMessage = await expectProtectedRpc('social_e2ee_key_register', {
  ...credentials,
  p_key_id: 'A'.repeat(43),
  p_public_key: { kty: 'EC', crv: 'P-256', x: 'A'.repeat(43), y: 'B'.repeat(43) },
});
const plainMessage = await expectProtectedRpc('social_message_send', {
  ...credentials,
  p_receiver_id: '22222222-2222-4222-8222-222222222222',
  p_text: 'Test',
});
console.log(`Live-Chat-RPCs erreichbar; erwartete Zugangssperren: ${keyMessage}; ${plainMessage}`);
