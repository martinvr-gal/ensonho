const pending = new Set<symbol>();
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

export function beginLoading() {
  const token = Symbol();
  pending.add(token);
  notify();
  return () => {
    pending.delete(token);
    notify();
  };
}

export function hasPendingLoading() {
  return pending.size > 0;
}

export function subscribeLoading(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
