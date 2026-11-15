(function () {
  'use strict';
  const config = window.SPIONIRO_LEGAL || {};
  document.querySelectorAll('[data-legal]').forEach(el => {
    const value = config[el.dataset.legal];
    if (typeof value === 'string' && value.trim()) el.textContent = value.trim();
  });
  const email = typeof config.email === 'string' ? config.email.trim() : '';
  const validEmail = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email);
  if (validEmail) document.querySelectorAll('[data-legal-email]').forEach(el => {
    const link = document.createElement('a');
    const subject = el.dataset.subject;
    link.href = 'mailto:' + encodeURIComponent(email).replace(/%40/g, '@') + (subject ? '?subject=' + encodeURIComponent(subject) : '');
    link.textContent = email;
    el.replaceChildren(link);
  });
  const phone = typeof config.phone === 'string' ? config.phone.trim() : '';
  const phoneNumber = phone.replace(/[\s()-]/g, '');
  const validPhone = /^\+[1-9]\d{6,14}$/.test(phoneNumber);
  if (validPhone) document.querySelectorAll('[data-legal-phone]').forEach(el => {
    const link = document.createElement('a');
    link.href = 'tel:' + phoneNumber;
    link.textContent = phone;
    el.replaceChildren(link);
  });
})();
