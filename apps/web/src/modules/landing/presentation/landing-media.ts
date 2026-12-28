export function matchesMedia(query: string) {
  return typeof window.matchMedia === "function" && window.matchMedia(query).matches;
}

export function prefersReducedMotion() {
  return matchesMedia("(prefers-reduced-motion: reduce)");
}
