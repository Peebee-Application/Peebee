export function createJobListLoader<Key extends string, Item>(
  publish: (key: Key, state: { loading?: boolean; items?: Item[]; error?: unknown }) => void,
) {
  let generation = 0;
  return {
    async load(requests: [Key, () => Promise<Item[]>][]) {
      const current = ++generation;
      await Promise.all(requests.map(async ([key, request]) => {
        publish(key, { loading: true });
        try {
          const items = await request();
          if (current === generation) publish(key, { loading: false, error: null, items });
        } catch (error) {
          if (current === generation) publish(key, { loading: false, error });
        }
      }));
    },
    invalidate() {
      generation++;
    },
  };
}
