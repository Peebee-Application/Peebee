// Bind credentials to the account rendered by this document. A storage update
// in another tab must never silently authorize this tab as a different user.
export function createBrowserSession(local, session, key) {
  const read = () => session.getItem(key) || local.getItem(key);
  let token = read();
  return {
    getToken: () => token,
    current: () => read() === token,
    set(next, persistent = local.getItem(key) === token && token !== null) {
      const previous = token;
      token = next;
      const chosen = persistent ? local : session;
      const other = persistent ? session : local;
      chosen.setItem(key, next);
      if (other.getItem(key) === previous) other.removeItem(key);
    },
    clear() {
      for (const storage of [local, session]) if (token !== null && storage.getItem(key) === token) storage.removeItem(key);
      token = null;
    },
  };
}
