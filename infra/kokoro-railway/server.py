import base64
import ctypes
import gc
import io
import json
import os
import subprocess
import tempfile
import threading
from typing import Any, Optional

import soundfile as sf
from fastapi import FastAPI, File, Form, Header, HTTPException, Response, UploadFile
from kokoro_onnx import Kokoro
from pydantic import BaseModel

MODEL_PATH = os.environ.get("KOKORO_MODEL_PATH", "/app/models/kokoro-v1.0.int8.onnx")
VOICES_PATH = os.environ.get("KOKORO_VOICES_PATH", "/app/models/voices-v1.0.bin")
LOW_MEMORY_MODE = os.environ.get("LOW_MEMORY_MODE", "1").strip() not in ("0", "false", "no")
POCKET_TTS_QUANTIZE = os.environ.get("POCKET_TTS_QUANTIZE", "1").strip() not in ("0", "false", "no")
MAX_EXPORTED_PROFILE_BYTES = 8 * 1024 * 1024
MAX_SAMPLE_DURATION_SEC = 10.0
MIN_SAMPLE_DURATION_SEC = 1.0


def load_api_keys() -> set[str]:
    raw = os.environ.get("API_KEYS", "").strip()
    if not raw:
        single = os.environ.get("TTS_API_KEY", "").strip()
        return {single} if single else set()
    try:
        parsed = json.loads(raw)
        if isinstance(parsed, list):
            return {str(k).strip() for k in parsed if str(k).strip()}
    except Exception:
        pass
    return {k.strip() for k in raw.split(",") if k.strip()}


ALLOWED_KEYS = load_api_keys()
app = FastAPI(title="Peebee Unified TTS (Kokoro + Pocket TTS)")

_engine_lock = threading.Lock()
kokoro: Optional[Kokoro] = None
pocket_model: Any = None
_pocket_voices: dict[str, Any] = {}


def _trim_memory() -> None:
    gc.collect()
    try:
        ctypes.CDLL("libc.so.6").malloc_trim(0)
    except Exception:
        pass


def get_kokoro_model() -> Kokoro:
    global kokoro, pocket_model
    if kokoro is not None:
        return kokoro
    if LOW_MEMORY_MODE and pocket_model is not None:
        pocket_model = None
        _pocket_voices.clear()
        _trim_memory()
    kokoro = Kokoro(MODEL_PATH, VOICES_PATH)
    return kokoro


def get_pocket_model() -> Any:
    global kokoro, pocket_model
    if pocket_model is not None:
        return pocket_model
    if LOW_MEMORY_MODE and kokoro is not None:
        kokoro = None
        _trim_memory()
    try:
        import torch
        from pocket_tts import TTSModel
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail=f"Pocket TTS is not installed on this container: {exc}",
        )
    hf_token = os.environ.get("HF_TOKEN", "").strip()
    if hf_token:
        os.environ.setdefault("HUGGING_FACE_HUB_TOKEN", hf_token)
    model = TTSModel.load_model()
    if POCKET_TTS_QUANTIZE:
        try:
            model = torch.quantization.quantize_dynamic(
                model, {torch.nn.Linear}, dtype=torch.qint8
            )
        except Exception:
            pass
    pocket_model = model
    return pocket_model


@app.on_event("startup")
def startup() -> None:
    with _engine_lock:
        try:
            get_kokoro_model()
        except Exception as exc:
            print(f"[startup] Kokoro deferred: {exc}")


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


def normalize_lang(lang_code: Optional[str], lang: Optional[str]) -> str:
    raw = (lang or lang_code or "en-us").strip().lower()
    if raw in ("a", "en", "en-us", "american"):
        return "en-us"
    if raw in ("b", "en-gb", "british"):
        return "en-gb"
    return "en-us"


def encode_pcm_audio(samples: Any, sample_rate: int, fmt: str, bitrate: str = "64k") -> tuple[bytes, str]:
    wav_buf = io.BytesIO()
    sf.write(wav_buf, samples, sample_rate, format="WAV", subtype="PCM_16")
    wav_bytes = wav_buf.getvalue()

    fmt_clean = (fmt or "mp3").strip().lower()
    if fmt_clean == "wav":
        return wav_bytes, "audio/wav"

    safe_bitrate = bitrate if bitrate in ("48k", "64k", "96k", "128k") else "64k"
    try:
        if fmt_clean == "aac":
            cmd = [
                "ffmpeg", "-hide_banner", "-loglevel", "error",
                "-i", "pipe:0",
                "-ac", "1", "-ar", str(sample_rate),
                "-c:a", "aac", "-b:a", safe_bitrate,
                "-f", "adts", "pipe:1",
            ]
            media_type = "audio/aac"
        else:
            cmd = [
                "ffmpeg", "-hide_banner", "-loglevel", "error",
                "-i", "pipe:0",
                "-ac", "1", "-ar", str(sample_rate),
                "-c:a", "libmp3lame", "-b:a", safe_bitrate,
                "-f", "mp3", "pipe:1",
            ]
            media_type = "audio/mpeg"
        proc = subprocess.run(
            cmd,
            input=wav_bytes,
            capture_output=True,
            check=True,
            timeout=30,
        )
        return proc.stdout, media_type
    except Exception:
        return wav_bytes, "audio/wav"


def normalize_sample_to_wav(raw_bytes: bytes, output_wav_path: str) -> float:
    with tempfile.NamedTemporaryFile(suffix=".input", delete=False) as tmp_in:
        tmp_in.write(raw_bytes)
        in_path = tmp_in.name
    try:
        cmd = [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", in_path,
            "-t", str(MAX_SAMPLE_DURATION_SEC),
            "-af", "highpass=f=70,alimiter=limit=0.95",
            "-ac", "1", "-ar", "24000",
            "-c:a", "pcm_s16le",
            output_wav_path,
        ]
        proc = subprocess.run(cmd, capture_output=True, timeout=30)
        if proc.returncode != 0:
            err = proc.stderr.decode("utf-8", errors="ignore").strip()
            raise HTTPException(status_code=400, detail=f"Could not decode voice sample: {err[:160]}")
        info = sf.info(output_wav_path)
        duration = float(info.duration or 0.0)
        if duration < MIN_SAMPLE_DURATION_SEC:
            raise HTTPException(
                status_code=400,
                detail=f"Voice sample is too short ({duration:.1f}s). Please provide at least 1 second of clear speech.",
            )
        return round(duration, 2)
    finally:
        try:
            os.remove(in_path)
        except Exception:
            pass


def _pocket_available() -> bool:
    try:
        import pocket_tts  # noqa: F401
        return True
    except Exception:
        return False


@app.get("/health")
def health() -> dict:
    return {
        "status": "healthy",
        "engine": "kokoro-onnx-int8+pocket-tts",
        "kokoro": os.path.exists(MODEL_PATH),
        "pocket_tts": _pocket_available(),
        "kokoro_loaded": kokoro is not None,
        "pocket_tts_loaded": pocket_model is not None,
        "cached_custom_voices": len(_pocket_voices),
        "low_memory_mode": LOW_MEMORY_MODE,
        "hf_token_set": bool(os.environ.get("HF_TOKEN", "").strip()),
    }


class SpeechRequest(BaseModel):
    model: Optional[str] = "kokoro"
    input: Optional[str] = None
    text: Optional[str] = None
    voice: Optional[str] = "af_heart"
    lang_code: Optional[str] = "a"
    lang: Optional[str] = None
    response_format: Optional[str] = "mp3"
    speed: Optional[float] = 1.0
    bitrate: Optional[str] = "64k"


class PocketSynthesizeRequest(BaseModel):
    voice_id: str
    text: str
    language: Optional[str] = "en"
    response_format: Optional[str] = "mp3"
    bitrate: Optional[str] = "96k"
    profile_b64: Optional[str] = None
    sample_b64: Optional[str] = None


@app.post("/v1/audio/speech")
def synthesize(
    req: SpeechRequest,
    authorization: Optional[str] = Header(default=None),
    x_api_key: Optional[str] = Header(default=None, alias="X-API-Key"),
) -> Response:
    check_auth(authorization, x_api_key)
    text = (req.input or req.text or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="Missing input text")
    if len(text) > 4000:
        raise HTTPException(status_code=400, detail="Text too long (max 4000 chars)")

    voice = (req.voice or "af_heart").strip()
    lang = normalize_lang(req.lang_code, req.lang)
    speed = float(req.speed or 1.0)
    fmt = (req.response_format or "mp3").strip().lower()

    with _engine_lock:
        model = get_kokoro_model()
        samples, sample_rate = model.create(text, voice=voice, speed=speed, lang=lang)

    audio_bytes, media_type = encode_pcm_audio(samples, sample_rate, fmt, req.bitrate or "64k")
    return Response(content=audio_bytes, media_type=media_type, headers={"X-TTS-Engine": "kokoro-onnx"})


@app.post("/v1/voices/compile")
def compile_voice(
    file: UploadFile = File(...),
    voice_id: str = Form(...),
    name: str = Form("Custom Voice"),
    language: str = Form("en"),
    authorization: Optional[str] = Header(default=None),
    x_api_key: Optional[str] = Header(default=None, alias="X-API-Key"),
) -> dict:
    check_auth(authorization, x_api_key)
    clean_id = voice_id.strip()
    if not clean_id:
        raise HTTPException(status_code=400, detail="Missing voice_id")

    raw_bytes = file.file.read()
    if not raw_bytes or len(raw_bytes) < 1024:
        raise HTTPException(status_code=400, detail="Voice sample file is empty or too small")

    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp_wav:
        wav_path = tmp_wav.name

    st_path = f"{wav_path}.safetensors"
    try:
        duration_sec = normalize_sample_to_wav(raw_bytes, wav_path)
        with _engine_lock:
            import torch
            model = get_pocket_model()
            with torch.no_grad():
                voice_state = model.get_state_for_audio_prompt(wav_path, truncate=True)
            _pocket_voices[clean_id] = voice_state

            profile_bytes: Optional[bytes] = None
            try:
                from pocket_tts import export_model_state
                export_model_state(voice_state, st_path)
                if os.path.exists(st_path) and os.path.getsize(st_path) <= MAX_EXPORTED_PROFILE_BYTES:
                    with open(st_path, "rb") as f:
                        profile_bytes = f.read()
            except Exception:
                profile_bytes = None

            if profile_bytes is None:
                with open(wav_path, "rb") as f:
                    wav_data = f.read()
                if len(wav_data) <= MAX_EXPORTED_PROFILE_BYTES:
                    profile_bytes = wav_data

        return {
            "ok": True,
            "voice_id": clean_id,
            "name": name.strip() or clean_id,
            "language": language.strip() or "en",
            "duration_sec": duration_sec,
            "profile_b64": base64.b64encode(profile_bytes).decode("ascii") if profile_bytes else None,
        }
    except HTTPException:
        raise
    except Exception as exc:
        msg = str(exc)
        if "401" in msg or "gated" in msg.lower() or "token" in msg.lower():
            raise HTTPException(
                status_code=503,
                detail="Pocket TTS requires HF_TOKEN with access to kyutai/pocket-tts on Railway.",
            )
        raise HTTPException(status_code=500, detail=f"Voice compilation failed: {msg[:200]}")
    finally:
        for p in (wav_path, st_path):
            try:
                if os.path.exists(p):
                    os.remove(p)
            except Exception:
                pass


@app.post("/v1/pocket/synthesize")
def pocket_synthesize(
    req: PocketSynthesizeRequest,
    authorization: Optional[str] = Header(default=None),
    x_api_key: Optional[str] = Header(default=None, alias="X-API-Key"),
) -> Response:
    check_auth(authorization, x_api_key)
    voice_id = (req.voice_id or "").strip()
    text = (req.text or "").strip()
    if not voice_id:
        raise HTTPException(status_code=400, detail="Missing voice_id")
    if not text:
        raise HTTPException(status_code=400, detail="Missing text")
    if len(text) > 1000:
        raise HTTPException(status_code=400, detail="Text too long (max 1000 chars)")

    with _engine_lock:
        import torch
        model = get_pocket_model()
        voice_state = _pocket_voices.get(voice_id)

        if voice_state is None:
            tmp_path: Optional[str] = None
            try:
                if req.profile_b64:
                    raw = base64.b64decode(req.profile_b64)
                    is_wav = len(raw) >= 4 and raw[:4] == b"RIFF"
                    suffix = ".wav" if is_wav else ".safetensors"
                    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tf:
                        tf.write(raw)
                        tmp_path = tf.name
                    with torch.no_grad():
                        voice_state = model.get_state_for_audio_prompt(tmp_path, truncate=True)
                    _pocket_voices[voice_id] = voice_state
                elif req.sample_b64:
                    raw = base64.b64decode(req.sample_b64)
                    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
                        tmp_path = tf.name
                    normalize_sample_to_wav(raw, tmp_path)
                    with torch.no_grad():
                        voice_state = model.get_state_for_audio_prompt(tmp_path, truncate=True)
                    _pocket_voices[voice_id] = voice_state
                else:
                    raise HTTPException(status_code=404, detail="voice_not_loaded")
            finally:
                if tmp_path and os.path.exists(tmp_path):
                    try:
                        os.remove(tmp_path)
                    except Exception:
                        pass

        with torch.no_grad():
            audio_tensor = model.generate_audio(voice_state, text)
        samples = audio_tensor.detach().cpu().numpy() if hasattr(audio_tensor, "detach") else audio_tensor
        sample_rate = int(getattr(model, "sample_rate", 24000))

    audio_bytes, media_type = encode_pcm_audio(
        samples, sample_rate, req.response_format or "mp3", req.bitrate or "96k"
    )
    return Response(content=audio_bytes, media_type=media_type, headers={"X-TTS-Engine": "pocket-tts"})


@app.delete("/v1/voices/{voice_id}")
def delete_voice(
    voice_id: str,
    authorization: Optional[str] = Header(default=None),
    x_api_key: Optional[str] = Header(default=None, alias="X-API-Key"),
) -> dict:
    check_auth(authorization, x_api_key)
    removed = _pocket_voices.pop(voice_id.strip(), None) is not None
    return {"ok": True, "voice_id": voice_id.strip(), "removed": removed}
