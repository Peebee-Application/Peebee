import { Container, getContainer } from "@cloudflare/containers";

export interface Env {
  KOKORO_CONTAINER: DurableObjectNamespace<KokoroContainer>;
  KOKORO_TTS_KEY?: string;
}

export class KokoroContainer extends Container<Env> {
  defaultPort = 8880;
  sleepAfter = "5m";
  enableInternet = false;
}

function isAuthorized(request: Request, env: Env): boolean {
  const secret = env.KOKORO_TTS_KEY?.trim();
  if (!secret) return true;
  const auth = request.headers.get("authorization") || "";
  const xKey = request.headers.get("x-api-key") || "";
  return auth === `Bearer ${secret}` || xKey === secret;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Public health check without waking/requiring auth on wrong paths
    if (url.pathname === "/" || url.pathname === "/status") {
      return Response.json({
        ok: true,
        service: "peebee-kokoro-cf",
        backend: "cloudflare-containers",
      });
    }

    if (url.pathname !== "/health" && !isAuthorized(request, env)) {
      return Response.json({ error: "unauthorized" }, { status: 401 });
    }

    const container = getContainer(env.KOKORO_CONTAINER, "primary");
    return container.fetch(request);
  },
};
