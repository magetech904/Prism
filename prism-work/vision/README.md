# Prism vision tool

Small OpenRouter vision helper for reference images and video frames.

## Setup

1. Copy `openrouter.config.example.json` to `openrouter.config.json` in the repo root.
2. Paste **your own** OpenRouter key into `api_key`. Alternatively set `OPENROUTER_API_KEY`.
3. The file is git-ignored. **No key is included in this repo and the author does not pay for your usage.**

The example model order is:

1. `nvidia/nemotron-3.5-super-vl:free`
2. `google/gemma-4-26b-a4b-it:free`
3. `google/gemini-3.8-flash` — paid fallback; remove it if you want free-only.

## Use

```powershell
python prism-work/vision/ask_vision.py --image "path/to/image.jpg"
python prism-work/vision/ask_vision.py --image frame1.jpg --image frame2.jpg --prompt "Describe the style."
python prism-work/vision/ask_vision.py --image poster.jpg --json
python prism-work/vision/ask_vision.py --image poster.jpg --dry-run
```

Images are resized to 768 px on the long side, JPEG quality 75, max 4 images per call. The tool returns the model's text, which model answered, token usage and cost (or JSON with `--json`). It never prints the key and refuses to send anything when no key is configured.

Free models can be rate-limited or unavailable; the fallback exists for that. If you want zero spend, remove the paid model entry from `openrouter.config.json`.
