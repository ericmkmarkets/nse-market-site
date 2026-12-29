/* What a section shows when its file did not arrive: the reason, a button, and a new try by itself when the
   connection is back or the section is opened again. MPRetry(el, text, again); `again` may return a promise. */
(() => {
  'use strict';
  window.MPRetry = (el, text, again) => {
    el.innerHTML = '<div class="empty retry" role="status"><p></p><button type="button" class="pill-btn">Try again</button></div>';
    const box = el.firstElementChild, btn = box.querySelector('button'), sec = el.closest('.sec'); box.querySelector('p').textContent = text;
    let done = false, wasOpen = !sec || sec.classList.contains('open');
    const go = async () => {
      if (done) return; done = true; window.removeEventListener('online', go); watch?.disconnect();
      if (!box.isConnected) return; // the section has been drawn since
      btn.disabled = true; btn.textContent = 'Loading…'; await again();
    };
    const watch = sec && new MutationObserver(() => { const open = sec.classList.contains('open'); if (open && !wasOpen) go(); wasOpen = open; });
    watch?.observe(sec, { attributes: true, attributeFilter: ['class'] });
    btn.addEventListener('click', go); window.addEventListener('online', go);
  };
})();
