/* Compatibility for cached pages: the floating legal menu has been removed. */
(function () {
  function remove() { document.querySelectorAll('.legal-access').forEach(el => el.remove()); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', remove, { once: true }); else remove();
})();
