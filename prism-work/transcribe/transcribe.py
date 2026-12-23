#!/usr/bin/env python3
"""Transcribe audio to the word-timing JSON the video renderer expects.

Output shape:
  [{"word": "Prism", "start": 0.0, "end": 0.22}, ...]

The model is downloaded by faster-whisper on first use unless --model points
at a local model directory. Run from the repo root:
  python prism-work/transcribe/transcribe.py voice.wav --out voice-words.json
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from faster_whisper import WhisperModel


def main() -> None:
    ap = argparse.ArgumentParser(description="Word-level transcription for Prism captions.")
    ap.add_argument("audio", help="Audio or video file to transcribe.")
    ap.add_argument("--out", default="voice-words.json", help="Output word-timings JSON.")
    ap.add_argument("--model", default="small.en", help="faster-whisper model name or local model path.")
    ap.add_argument("--language", default="en", help="Spoken language code, or 'auto'.")
    ap.add_argument("--device", default="cpu", choices=["cpu", "cuda", "auto"])
    ap.add_argument("--compute-type", default="int8", help="e.g. int8, int8_float16, float16.")
    ap.add_argument("--beam-size", type=int, default=5)
    args = ap.parse_args()

    if not Path(args.audio).is_file():
        raise SystemExit(f"Audio file not found: {args.audio}")

    model = WhisperModel(args.model, device=args.device, compute_type=args.compute_type)
    language = None if args.language.lower() == "auto" else args.language
    segments, info = model.transcribe(
        args.audio,
        language=language,
        word_timestamps=True,
        vad_filter=True,
        beam_size=args.beam_size,
        condition_on_previous_text=False,
    )
    words = []
    for segment in segments:
        for word in segment.words or []:
            text = word.word.strip()
            if text:
                words.append({"word": text, "start": round(word.start, 3), "end": round(word.end, 3)})

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(words, indent=2), encoding="utf-8")
    print(json.dumps({
        "out": str(out),
        "duration": round(info.duration, 2),
        "language": info.language,
        "words": len(words),
        "model": args.model,
    }, indent=2))


if __name__ == "__main__":
    main()
