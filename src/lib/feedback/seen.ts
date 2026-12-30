/**
 * Whether the replies on My feedback have been read since this page loaded.
 * Kept as state, not sent as an event: the page can finish before the header's
 * button is ready to listen, and the badge would then stay. Browser only.
 */
let read = false;
const listeners = new Set<() => void>();
const set = (v: boolean) => {
  if (read === v) return;
  read = v;
  listeners.forEach((l) => l());
};

export const repliesRead = () => set(true);
/** A fresh count has come from the server, so it stands on its own again. */
export const repliesCounted = () => set(false);
export const isRead = () => read;
export function onRead(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
