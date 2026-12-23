/* Scroll-in animation for the Who We Are and What We Do pages. Without this file, everything simply shows. */
(() => {
  'use strict';
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window) || !Element.prototype.animate) return;

  const pick = '.spx-section .spx-kicker, .spx-section .spx-h2, .spx-section .spx-lead, .spx-split > *, .spx-grid > *, .spx-tiles > *, ' +
    '.spx-timeline > li, .spx-table, .spx-letter, .spx-quote, .spx-monogram, .spx-disclaimer, .spx-cta-band .spx-wrap > *';
  const found = Array.from(document.querySelectorAll(pick));
  // Animate the outer block only, never a block and its child together
  const items = found.filter(el => !found.some(other => other !== el && other.contains(el)));

  const seen = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const el = entry.target;
      seen.unobserve(el);
      const siblings = Array.from(el.parentElement.children);
      const split = el.parentElement.classList.contains('spx-split');
      const from = split ? (siblings.indexOf(el) ? '36px 0' : '-36px 0') : '0 32px';
      el.classList.remove('spm-wait');
      el.animate([{ opacity: 0, translate: from }, { opacity: 1, translate: '0 0' }],
        { duration: 750, delay: Math.min(siblings.indexOf(el), 5) * 90, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'backwards' });
    }
  }, { threshold: 0.08 });

  for (const el of items) {
    if (el.getBoundingClientRect().top < innerHeight) continue; // already on screen: leave it
    el.classList.add('spm-wait');
    seen.observe(el);
  }
})();
