/** Coalesce settings reads and retain the last result for this session only.
 * Every load still checks the server; navigation can render the snapshot first. */
export function createSettingsResource<T>(fetchSettings: () => Promise<T>, scope: () => string) {
  let saved: { scope: string; value: T } | null = null;
  let pending: { scope: string; promise: Promise<T> } | null = null;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: (): T | null => saved?.scope === scope() ? saved.value : null,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    load(): Promise<T> {
      const key = scope();
      if (pending?.scope === key) return pending.promise;
      const promise = Promise.resolve().then(fetchSettings).then(value => {
        if (scope() === key) {
          saved = { scope: key, value };
          listeners.forEach(listener => listener());
        }
        return value;
      }).finally(() => { if (pending?.promise === promise) pending = null; });
      pending = { scope: key, promise };
      return promise;
    },
  };
}
