# Kokoro TTS on Railway

Self-hosted Kokoro-82M CPU server using the official `ghcr.io/remsky/kokoro-fastapi-cpu:latest` image (port `8880`, OpenAI-compatible `/v1/audio/speech`, public `/health`).

## Deploy (requires Railway Hobby / Pro plan)

From `infra/kokoro-railway`:

```bash
railway init --name peebee-kokoro-tts
railway add --service kokoro-tts --image ghcr.io/remsky/kokoro-fastapi-cpu:latest --variables "PORT=8880" --variables 'API_KEYS=["REPLACE_WITH_KOKORO_TTS_KEY"]'
railway domain --service kokoro-tts
```

Then paste the generated `https://...up.railway.app` URL into **Admin → Settings → Learning AIs → Kokoro Self-Host Backends → Railway URL** and set `KOKORO_TTS_KEY` (or `KOKORO_RAILWAY_KEY`) on `peebee-api`.
