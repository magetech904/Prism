#!/usr/bin/env python3
"""Prism local voice — Kokoro 82M (ONNX), free and offline.

Examples:
  python prism-work/voice/kokoro_tts.py --list-voices
  python prism-work/voice/kokoro_tts.py --text "Hello from Prism." --voice af_heart --out prism-work/voice/samples/hello.wav
  python prism-work/voice/kokoro_tts.py --text-file script.txt --voice bf_emma --out voice.wav --speed 0.95

Model files live in prism-work/voice/models/ and were downloaded from the
kokoro-onnx v1.0 release. No network is used at generation time.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
import wave
from pathlib import Path

import numpy as np

SCRIPT_DIR = Path(__file__).resolve().parent
MODEL_PATH = SCRIPT_DIR / "models" / "kokoro-v1.0.onnx"
VOICES_PATH = SCRIPT_DIR / "models" / "voices-v1.0.bin"


def load_voices() -> list[str]:
    data = np.load(VOICES_PATH)
    return sorted(data.files if hasattr(data, "files") else [])


def list_voices() -> list[str]:
    # The .bin is an npz archive; its keys are the voice names.
    data = np.load(VOICES_PATH, allow_pickle=False)
    names = sorted(data.files)
    data.close()
    return names


def write_wav(path: Path, samples: np.ndarray, sample_rate: int) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    clipped = np.clip(samples, -1.0, 1.0)
    pcm = (clipped * 32767.0).astype("<i2")
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sample_rate)
        w.writeframes(pcm.tobytes())


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate a WAV with local Kokoro 82M (free, offline).")
    parser.add_argument("--text", help="Text to speak.")
    parser.add_argument("--text-file", help="Read text from a UTF-8 file instead of --text.")
    parser.add_argument("--voice", help="Kokoro voice name, e.g. af_heart or af_bella.")
    parser.add_argument("--out", help="Output WAV path.")
    parser.add_argument("--speed", type=float, default=1.0, help="Speech speed, 0.5-2.0 (default 1.0).")
    parser.add_argument("--lang", default="en-us", help="Phoneme language, en-us or en-gb (default en-us).")
    parser.add_argument("--no-trim", action="store_true", help="Keep Kokoro's leading/trailing silence.")
    parser.add_argument("--list-voices", action="store_true", help="Print available voices and exit.")
    parser.add_argument("--json", action="store_true", help="Print a JSON result summary.")
    args = parser.parse_args()

    if args.list_voices:
        print("\n".join(list_voices()))
        return 0

    if args.text_file:
        text = Path(args.text_file).read_text(encoding="utf-8")
    elif args.text:
        text = args.text
    else:
        parser.error("Provide --text or --text-file.")
    text = " ".join(text.split())
    if not text:
        parser.error("Text is empty.")
    if not args.voice:
        parser.error("Provide --voice (run --list-voices to see names).")
    if not args.out:
        parser.error("Provide --out path/to/file.wav.")
    if not 0.5 <= args.speed <= 2.0:
        parser.error("--speed must be between 0.5 and 2.0.")
    if not MODEL_PATH.exists() or not VOICES_PATH.exists():
        print(f"Kokoro model files missing in {SCRIPT_DIR / 'models'}", file=sys.stderr)
        return 2

    # Import after argument checks so --list-voices is quick.
    from kokoro_onnx import Kokoro

    started = time.time()
    ko = Kokoro(str(MODEL_PATH), str(VOICES_PATH))
    loaded = time.time()
    audio, sample_rate = ko.create(
        text,
        voice=args.voice,
        speed=args.speed,
        lang=args.lang,
        trim=not args.no_trim,
    )
    finished = time.time()
    audio = np.asarray(audio, dtype=np.float32).reshape(-1)
    out_path = Path(args.out)
    write_wav(out_path, audio, sample_rate)
    audio_seconds = len(audio) / sample_rate
    gen_seconds = finished - loaded
    result = {
        "out": str(out_path.resolve()),
        "voice": args.voice,
        "text_chars": len(text),
        "audio_seconds": round(audio_seconds, 2),
        "sample_rate": sample_rate,
        "load_seconds": round(loaded - started, 2),
        "generate_seconds": round(gen_seconds, 2),
        "total_seconds": round(finished - started, 2),
        "real_time_factor": round(gen_seconds / audio_seconds, 2) if audio_seconds else None,
    }
    if args.json:
        print(json.dumps(result, indent=2))
    else:
        print(
            f"wrote {result['out']} — {result['audio_seconds']} s, voice {result['voice']}, "
            f"generated in {result['generate_seconds']} s (RTF {result['real_time_factor']})"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
