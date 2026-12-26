export function isAppReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  const sysReduced =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const docReduced = document.documentElement.classList.contains('reduce-motion');
  return sysReduced || docReduced;
}
