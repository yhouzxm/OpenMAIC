// Protected image streams are deliberately bounded. A page with several images can
// temporarily hit the limit, so stagger retries without widening server admission.
export function retryLectureImages(root: HTMLElement | Document) {
  const attempts = new WeakMap<HTMLImageElement, number>();
  const timers = new Set<number>();
  let nextRetry = 0;
  const onError = (event: Event) => {
    const img = event.target;
    if (
      !(img instanceof HTMLImageElement) ||
      !img.closest('.lecture-body, .lecture-reading, .zhiban-lecture-player-body')
    )
      return;
    const src = img.getAttribute('src');
    if (
      !src ||
      !/^\/api\/zhiban\/content\/[^/]+\/offerings\/[^/]+\/resources\/[^/]+\/assets\/[^/?]+\?/.test(
        src,
      )
    )
      return;
    const count = attempts.get(img) ?? 0;
    if (count >= 3) return;
    attempts.set(img, count + 1);
    const now = performance.now();
    const at = Math.max(nextRetry, now + 250 * 2 ** count);
    nextRetry = at + 250;
    const timer = window.setTimeout(() => {
      timers.delete(timer);
      if (!root.contains(img) || img.naturalWidth || img.getAttribute('src') !== src) return;
      img.removeAttribute('src');
      img.src = src;
    }, at - now);
    timers.add(timer);
  };
  root.addEventListener('error', onError, true);
  return () => {
    root.removeEventListener('error', onError, true);
    timers.forEach((timer) => window.clearTimeout(timer));
  };
}
