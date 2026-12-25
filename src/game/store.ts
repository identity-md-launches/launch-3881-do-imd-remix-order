// Best score and mute choice. A sandboxed frame may refuse storage, so failures are ignored.
export function load(key: string): string | null {
  try { return localStorage.getItem(`soggy-haul:${key}`); } catch { return null; }
}
export function save(key: string, value: string) {
  try { localStorage.setItem(`soggy-haul:${key}`, value); } catch { /* kept for this visit only */ }
}
