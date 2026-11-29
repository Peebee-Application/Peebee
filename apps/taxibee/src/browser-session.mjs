// Bind credentials to the account rendered by this document. A storage update
// in another tab must never silently authorize this tab as a different user.
export function createBrowserSession(local, session, key, changeKey = key + '.changed') {
  const read = () => session.getItem(key) || local.getItem(key);
  let token = read();
  let generation = local.getItem(changeKey);
  const notify = () => {
    generation = crypto.randomUUID();
    local.setItem(changeKey, generation);
  };
  return {
    getToken: () => token,
    // The shared generation also catches private-session changes while a tab
    // is suspended or restored from the browser's back/forward cache.
    current: () => read() === token && local.getItem(changeKey) === generation,
    notify,
    set(next, persistent = local.getItem(key) === token && token !== null) {
      const previous = token;
      token = next;
      const chosen = persistent ? local : session;
      const other = persistent ? session : local;
      chosen.setItem(key, next);
      if (other.getItem(key) === previous) other.removeItem(key);
      notify();
    },
    clear() {
      for (const storage of [local, session]) if (token !== null && storage.getItem(key) === token) storage.removeItem(key);
      token = null;
    },
  };
}
