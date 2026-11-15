// Bann-System: SQL-Test (supabase/tests/account_bans.sql) gegen die Datenbank – alles in einer Transaktion
// mit ROLLBACK, es bleiben keine Daten zurück.
//   node scripts/test-account-bans-sql.mjs                  → Test gegen die laufende Datenbank (Migration eingespielt)
//   node scripts/test-account-bans-sql.mjs --with-migration → spielt vorher die Migration in derselben Transaktion ein
//                                                            (Trockenlauf vor dem echten Einspielen)
// psql-Befehl über ACCOUNT_BANS_PSQL anpassbar (Standard: Raspberry Pi per SSH, siehe Projektdoku).
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const PSQL = process.env.ACCOUNT_BANS_PSQL || 'ssh spioniro-pi docker exec -i supabase-db psql -U postgres -d postgres';
let sql = readFileSync(new URL('../supabase/tests/account_bans.sql', import.meta.url), 'utf8');
if (process.argv.includes('--with-migration')) {
  const mig = readFileSync(new URL('../supabase/migrations/20261115210000_account_bans.sql', import.meta.url), 'utf8')
    .replace(/^begin;\s*$/m, '').replace(/^commit;\s*$/m, '');
  sql = sql.replace(/^begin;\s*$/m, () => 'begin;\n' + mig);   // Funktion statt String: „$$“ bliebe sonst nicht erhalten
}
const [cmd, ...args] = PSQL.split(' ');
const res = spawnSync(cmd, args.concat(['-v', 'ON_ERROR_STOP=1']), { input: sql, encoding: 'utf8', maxBuffer: 64 << 20 });
const out = (res.stdout || '') + (res.stderr || '');
if (res.status !== 0 || !/ok\|account_bans/.test(out)) {
  console.error('✗ Bann-Test fehlgeschlagen:\n' + out.split(/\r?\n/).filter(l => /ERROR|FAIL|DETAIL|CONTEXT/.test(l)).slice(0, 8).join('\n'));
  process.exit(1);
}
console.log('✓ Bann-System' + (process.argv.includes('--with-migration') ? ' (inkl. Migration, Trockenlauf)' : '') + ': Namensbann, Bestenlisten-Bann, Sperre, Admin-RPCs – alles zurückgerollt');
