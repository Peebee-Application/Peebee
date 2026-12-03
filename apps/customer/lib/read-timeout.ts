/** Bound customer GETs, including JSON body downloads. Writes are never
 * aborted or retried here: their outcome must remain server-confirmed. */
export function createReadTimeoutFetch(base: typeof fetch, timeoutMs: () => number): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : null;
    const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
    if (method !== "GET") return base(input, init);
    const controller = new AbortController();
    const originalSignal = init?.signal ?? request?.signal;
    const cancel = () => controller.abort(originalSignal?.reason);
    if (originalSignal?.aborted) cancel();
    else originalSignal?.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(() => controller.abort(new DOMException("This is taking too long. Please try again.", "TimeoutError")), timeoutMs());
    try {
      const response = await base(input, { ...init, signal: controller.signal });
      if ([204, 205, 304].includes(response.status) || !response.headers.get("content-type")?.includes("application/json")) return response;
      const body = await response.arrayBuffer();
      return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
    } finally {
      clearTimeout(timer);
      originalSignal?.removeEventListener("abort", cancel);
    }
  }) as typeof fetch;
}
