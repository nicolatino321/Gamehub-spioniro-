/* Neue Nachrichten verfolgen, bis der Nutzer im Verlauf nach oben scrollt. */
window.DrawChatScroll = {
  create(list, limit = 160) {
    let following = true, lastTop = list.scrollTop, savedTop = lastTop;
    let lastHeight = list.clientHeight, frame = 0, touchY = null;
    const bottom = () => list.scrollHeight - list.clientHeight - list.scrollTop <= 2;
    function sync() {
      if (!list.clientHeight) { lastHeight = 0; return; }
      list.scrollTop = following ? list.scrollHeight : savedTop;
      lastTop = list.scrollTop; lastHeight = list.clientHeight;
    }
    function afterLayout() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(sync);
    }
    function pause() {
      if (list.scrollHeight <= list.clientHeight + 2) return;
      following = false; savedTop = list.scrollTop; lastTop = savedTop;
    }
    list.addEventListener('scroll', () => {
      if (!list.clientHeight) { lastHeight = 0; return; }
      // Größenänderungen und das Ein-/Ausklappen bei der Tastatur sind kein Hochscrollen.
      if (lastHeight !== list.clientHeight) { sync(); return; }
      if (bottom()) following = true;
      else if (list.scrollTop < lastTop - 0.5) following = false;
      lastTop = list.scrollTop;
      if (!following) savedTop = lastTop;
    }, { passive: true });
    list.addEventListener('wheel', e => { if (e.deltaY < 0) pause(); }, { passive: true });
    list.addEventListener('touchstart', e => { touchY = e.touches[0]?.clientY ?? null; }, { passive: true });
    list.addEventListener('touchmove', e => {
      if (touchY !== null && e.touches[0]?.clientY > touchY + 3) pause();
    }, { passive: true });
    list.addEventListener('keydown', e => {
      if (['ArrowUp','PageUp','Home'].includes(e.key) || (e.key === ' ' && e.shiftKey)) pause();
    });
    new MutationObserver(afterLayout).observe(list, { childList: true, subtree: true, characterData: true });
    if (window.ResizeObserver) new ResizeObserver(afterLayout).observe(list);
    document.fonts?.ready.then(afterLayout);
    return {
      append(node) {
        const top = list.scrollTop;
        list.appendChild(node);
        let removed = 0;
        const gap = parseFloat(getComputedStyle(list).rowGap) || 0;
        while (list.children.length > limit) {
          removed += list.firstElementChild.offsetHeight + gap;
          list.firstElementChild.remove();
        }
        if (!following && list.clientHeight) savedTop = Math.max(0, top - removed);
        sync(); afterLayout();
      },
      reset() { following = true; savedTop = 0; lastTop = 0; sync(); afterLayout(); },
      beforeLayout() { if (!following && list.clientHeight) savedTop = list.scrollTop; },
      afterLayout,
    };
  },
};
