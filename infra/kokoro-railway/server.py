import io
import json
import os
import subprocess
import tempfile
from typing import Optional

import soundfile as sf
from fastapi import FastAPI, Header, HTTPException, Response
from kokoro_onnx import Kokoro
from pydantic import BaseModel

MODEL_PATH = os.environ.get("KOKORO_MODEL_PATH", "/app/models/kokoro-v1.0.int8.onnx")
VOICES_PATH = os.environ.get("KOKORO_VOICES_PATH", "/app/models/voices-v1.0.bin")

def load_api_keys() -> set[str]:
    raw = os.environ.get("API_KEYS", "").strip()
    if not raw:
        return set()
    try:
        parsed = json.loads(raw)
        if isinstance(parsed, list):
            return {str(k).strip() for k in parsed if str(k).strip()}
    except Exception:
        pass
    return {k.strip() for k in raw.split(",") if k.strip()}

ALLOWED_KEYS = load_api_keys()
app = FastAPI(title="Peebee Kokoro ONNX TTS")
kokoro: Optional[Kokoro] = None

@app.on_event("startup")
def startup() -> None:
    global kokoro
    kokoro = Kokoro(MODEL_PATH, VOICES_PATH)

def check_auth(authorization: Optional[str], x_api_key: Optional[str]) -> None:
    if not ALLOWED_KEYS:
        return
    token = ""
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()
    elif x_api_key:
        token = x_api_key.strip()
    if token not in ALLOWED_KEYS:
        raise HTTPException(status_code=401, detail="Invalid or missing API key")

@app.get("/health")
def health() -> dict:
    if kokoro is None:
        raise HTTPException(status_code=503, detail="Model loading")
    return {"status": "healthy", "engine": "kokoro-onnx-int8"}

class SpeechRequest(BaseModel):
    model: Optional[str] = "kokoro"
    input: Optional[str] = None
    text: Optional[str] = None
    voice: Optional[str] = "af_heart"
    lang_code: Optional[str] = "a"
    lang: Optional[str] = None
    response_format: Optional[str] = "mp3"
    speed: Optional[float] = 1.0

def normalize_lang(lang_code: Optional[str], lang: Optional[str]) -> str:
    raw = (lang or lang_code or "en-us").strip().lower()
    if raw in ("a", "en", "en-us", "american"):
        return "en-us"
    if raw in ("b", "en-gb", "british"):
        return "en-gb"
    return "en-us"

@app.post("/v1/audio/speech")
def synthesize(
    req: SpeechRequest,
    authorization: Optional[str] = Header(default=None),
    x_api_key: Optional[str] = Header(default=None, alias="X-API-Key"),
) -> Response:
    check_auth(authorization, x_api_key)
    if kokoro is None:
        raise HTTPException(status_code=503, detail="Model loading")
    text = (req.input or req.text or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="Missing input text")
    if len(text) > 4000:
        raise HTTPException(status_code=400, detail="Text too long (max 4000 chars)")

    voice = (req.voice or "af_heart").strip()
    lang = normalize_lang(req.lang_code, req.lang)
    speed = float(req.speed or 1.0)
    fmt = (req.response_format or "mp3").strip().lower()

    samples, sample_rate = kokoro.create(text, voice=voice, speed=speed, lang=lang)
    wav_buf = io.BytesIO()
    sf.write(wav_buf, samples, sample_rate, format="WAV")
    wav_bytes = wav_buf.getvalue()

    if fmt == "wav":
        return Response(content=wav_bytes, media_type="audio/wav")

    try:
        if fmt == "aac":
            cmd = [
                "ffmpeg", "-hide_banner", "-loglevel", "error",
                "-i", "pipe:0",
                "-ac", "1", "-ar", "24000",
                "-c:a", "aac", "-b:a", "64k",
                "-f", "adts", "pipe:1",
            ]
            media_type = "audio/aac"
        else:
            cmd = [
                "ffmpeg", "-hide_banner", "-loglevel", "error",
                "-i", "pipe:0",
                "-ac", "1", "-ar", "24000",
                "-c:a", "libmp3lame", "-b:a", "64k",
                "-f", "mp3", "pipe:1",
            ]
            media_type = "audio/mpeg"
        proc = subprocess.run(
            cmd,
            input=wav_bytes,
            capture_output=True,
            check=True,
            timeout=20,
        )
        return Response(content=proc.stdout, media_type=media_type)
    except Exception:
        return Response(content=wav_bytes, media_type="audio/wav")
