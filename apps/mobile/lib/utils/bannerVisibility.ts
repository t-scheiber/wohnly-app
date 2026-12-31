// A sheet can come from an ancestor (e.g. the app-wide update dialog).
// Count overlapping native modals so closing one cannot expose a banner.
const listeners = new Set<() => void>();
let modals = 0;

export function modalOpened() {
  modals++;
  listeners.forEach(notify => notify());
  return () => {
    modals--;
    listeners.forEach(notify => notify());
  };
}

export function subscribeToModals(notify: () => void) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}

export const hasModal = () => modals > 0;
