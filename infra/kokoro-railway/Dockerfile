FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    KOKORO_MODEL_PATH=/app/models/kokoro-v1.0.int8.onnx \
    KOKORO_VOICES_PATH=/app/models/voices-v1.0.bin \
    LOW_MEMORY_MODE=1 \
    POCKET_TTS_QUANTIZE=1 \
    MALLOC_ARENA_MAX=2 \
    OMP_NUM_THREADS=1 \
    PORT=8880

RUN apt-get update && apt-get install -y --no-install-recommends \
      curl espeak-ng libsndfile1 ffmpeg \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install CPU-only PyTorch first to keep the container image small.
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

RUN mkdir -p /app/models \
    && curl -fSL -o /app/models/kokoro-v1.0.int8.onnx \
       https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.int8.onnx \
    && curl -fSL -o /app/models/voices-v1.0.bin \
       https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin

COPY server.py .

EXPOSE 8880

CMD ["sh", "-c", "uvicorn server:app --host 0.0.0.0 --port ${PORT:-8880}"]
