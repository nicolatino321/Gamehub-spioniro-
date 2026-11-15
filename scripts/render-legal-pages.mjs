// Übernimmt öffentliche Betreiberangaben in die HTML-Dateien, auch für Aufrufe ohne JavaScript.
import { readFileSync, writeFileSync } from 'node:fs';
import vm from 'node:vm';
import { pathToFileURL } from 'node:url';
const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function renderLegalHtml(html, config) {
  html = html.replace(/<(dd|p|span|strong)([^>]*\bdata-legal="([^"]+)"[^>]*)>[\s\S]*?<\/\1>/g, (match, tag, attrs, key) => {
    const value = config[key];
    return typeof value === 'string' && value.trim() ? `<${tag}${attrs}>${escape(value.trim())}</${tag}>` : match;
  });
  const email = typeof config.email === 'string' ? config.email.trim() : '';
  const phone = typeof config.phone === 'string' ? config.phone.trim() : '';
  const phoneNumber = phone.replace(/[\s()-]/g, '');
  const validPhone = /^\+[1-9]\d{6,14}$/.test(phoneNumber);
  if (validPhone) html = html.replace(/<(dd|span)([^>]*\bdata-legal-phone\b[^>]*)>[\s\S]*?<\/\1>/g, (match, tag, attrs) =>
    `<${tag}${attrs}><a href="tel:${phoneNumber}">${escape(phone)}</a></${tag}>`);
  if (/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) {
    html = html.replace(/<(dd|span)([^>]*\bdata-legal-email\b[^>]*)>[\s\S]*?<\/\1>/g, (match, tag, attrs) => {
      const subject = attrs.match(/data-subject="([^"]*)"/)?.[1];
      const href = 'mailto:' + encodeURIComponent(email).replace(/%40/g, '@') + (subject ? '?subject=' + encodeURIComponent(subject) : '');
      return `<${tag}${attrs}><a href="${escape(href)}">${escape(email)}</a></${tag}>`;
    });
    html = html.replace(/^[ \t]*<noscript>[\s\S]*?<\/noscript>\r?\n?/gm, '');
  }
  return html;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const context = vm.createContext({ window: {} });
  vm.runInContext(readFileSync(new URL('../legal-config.js', import.meta.url), 'utf8'), context);
  const config = context.window.SPIONIRO_LEGAL || {};
  for (const file of ['imprint.html', 'datenschutz.html', 'nutzungsbedingungen.html', 'kontakt.html']) {
    const url = new URL('../' + file, import.meta.url);
    const before = readFileSync(url, 'utf8');
    const after = renderLegalHtml(before, config);
    if (before !== after) writeFileSync(url, after);
  }
  console.log('Vorhandene öffentliche Angaben in Rechtstexte übernommen. Interne Prüfpunkte: npm run legal:check.');
}
