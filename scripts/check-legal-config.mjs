import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const context = vm.createContext({ window: {} });
vm.runInContext(readFileSync(new URL('../legal-config.js', import.meta.url), 'utf8'), context);
const config = context.window.SPIONIRO_LEGAL || {};
const labels = {
  operatorName: 'vollständiger Betreibername', operatorType: 'Betreiberstatus / Rechtsform',
  address: 'zustellfähige Anschrift', email: 'Kontakt-E-Mail', phone: 'Kontakt-Telefonnummer',
  additionalImprint: 'Angaben zum privaten Angebot',
  supabaseRegion: 'Datenbankbetrieb und bestätigter Serverstandort', hostingRetention: 'Hosting-/Protokoll- und Backupfristen',
  databaseRetention: 'Datenbank-Löschkonzept', internationalTransfers: 'Empfänger, Länder und Übermittlungsgrundlagen',
  supervisoryAuthority: 'zuständige Datenschutzaufsicht',
};
const missing = Object.entries(labels).filter(([key]) => typeof config[key] !== 'string' || !config[key].trim()).map(([, label]) => label);
if (config.email && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(config.email.trim())) missing.push('gültige Kontakt-E-Mail');
if (config.phone && !/^\+[1-9]\d{6,14}$/.test(config.phone.replace(/[\s()-]/g, ''))) missing.push('gültige internationale Telefonnummer');
if (config.reviewed !== true) missing.push('abgeschlossene Prüfung laut docs/RECHTLICHE_FREIGABE.md');
if (missing.length) {
  console.error('GESAMTPRÜFUNG DER RECHTSTEXTE NOCH OFFEN:\n' + missing.map(label => '- ' + label).join('\n'));
  process.exitCode = 1;
} else console.log('Konfiguration vollständig markiert. Dies ist keine juristische Prüfung oder Rechtssicherheitsgarantie.');
