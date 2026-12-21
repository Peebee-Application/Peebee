/** Debounce catalogue filters and discard every result from a superseded view. */
export function startLearnCatalogRequest<T>(options: {
  delayMs: number;
  load: () => Promise<T>;
  onStart: () => void;
  onSuccess: (result: T) => void;
  onError: (error: unknown) => void;
  onFinish: () => void;
}): () => void {
  let active = true;
  options.onStart();
  const timer = setTimeout(async () => {
    try {
      const result = await options.load();
      if (active) options.onSuccess(result);
    } catch (error) {
      if (active) options.onError(error);
    } finally {
      if (active) options.onFinish();
    }
  }, options.delayMs);
  return () => { active = false; clearTimeout(timer); };
}
