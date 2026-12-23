#!/usr/bin/env python3
"""Prism vision tool — send one image or a few resized frames to OpenRouter.

The key is read from openrouter.config.json (api_key) or OPENROUTER_API_KEY.
It is never printed. Images are downscaled before sending to keep tokens low.

Examples:
  python prism-work/vision/ask_vision.py --image "docs/samples/philosophy-01-hook.png"
  python prism-work/vision/ask_vision.py --image frame1.jpg --image frame2.jpg --prompt "Describe the layout and style."
  python prism-work/vision/ask_vision.py --image poster.jpg --json
  python prism-work/vision/ask_vision.py --image poster.jpg --dry-run
"""
from __future__ import annotations

import argparse
import base64
import io
import json
import os
import sys
from pathlib import Path
from typing import Any

import requests
from PIL import Image, ImageOps

# Windows PowerShell redirects default to cp1252; keep the naira sign and
# other non-ASCII characters intact when results are saved to files.
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_CONFIG = ROOT / "openrouter.config.json"

DEFAULT_PROMPT = """You are Prism's visual design analyst. Study the attached image(s) as design references, not as content to copy.
For each image, report concisely and concretely:
1. Layout and focal point; where the eye lands; use of space.
2. Palette: approximate hex values for the main colours, and which one is the accent.
3. Type: serif/sans/script feel, weight, scale, case, and how text is used.
4. Background treatment: flat, photo, texture, gradient, etc.
5. Shapes and accents: borders, lines, stickers, ornaments; only what you can see.
6. Editable slots: photo, name, date, logo, headline, body copy, CTA.
7. How it could animate: reveal order, a simple motion idea, if it were a video card.
8. One line on why it works.
Also transcribe the key headline/name/date text you can read. Describe the visual STYLE, not just the subject. If you cannot see something, say so; do not invent details."""


def load_config(path: Path) -> dict[str, Any]:
    if not path.exists():
        raise SystemExit(f"Config not found: {path}")
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as e:
        raise SystemExit(f"Config is not valid JSON: {e}")


def resolve_key(cfg: dict[str, Any]) -> tuple[str | None, str]:
    env_name = cfg.get("api_key_env") or "OPENROUTER_API_KEY"
    if cfg.get("api_key"):
        return str(cfg["api_key"]).strip(), "config"
    if os.environ.get(env_name):
        return os.environ[env_name].strip(), f"env:{env_name}"
    return None, ""


def prepare_image(path: Path, max_side: int, quality: int) -> tuple[str, tuple[int, int], int]:
    with Image.open(path) as im:
        im = ImageOps.exif_transpose(im).convert("RGB")
        original = im.size
        im.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        im.save(buf, format="JPEG", quality=quality, optimize=True)
        raw = buf.getvalue()
        b64 = base64.b64encode(raw).decode("ascii")
        size = im.size
    # Rough vision-token estimate: 28 px patches, ~1 token per patch.
    patches = max(1, (size[0] // 28) * (size[1] // 28))
    return f"data:image/jpeg;base64,{b64}", size, patches


def extract_text(content: Any) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts = []
        for item in content:
            if isinstance(item, dict) and item.get("type") == "text":
                parts.append(str(item.get("text", "")))
            elif isinstance(item, str):
                parts.append(item)
        return "\n".join(p for p in parts if p)
    return str(content)


def usd_cost(usage: dict[str, Any], model: dict[str, Any]) -> float | None:
    if "cost" in usage and usage["cost"] is not None:
        try:
            return float(usage["cost"])
        except (TypeError, ValueError):
            pass
    p = usage.get("prompt_tokens")
    c = usage.get("completion_tokens")
    if p is None or c is None:
        return None
    if not model.get("paid"):
        return 0.0
    prompt_price = float(model.get("prompt_usd_per_million", 0) or 0)
    completion_price = float(model.get("completion_usd_per_million", 0) or 0)
    return (float(p) * prompt_price + float(c) * completion_price) / 1_000_000


def main() -> int:
    ap = argparse.ArgumentParser(description="Ask an OpenRouter vision model about one image or a few frames.")
    ap.add_argument("--image", action="append", required=True, help="Image path; repeat for up to max_images frames.")
    ap.add_argument("--prompt", default=DEFAULT_PROMPT, help="Question for the vision model.")
    ap.add_argument("--config", default=str(DEFAULT_CONFIG), help="OpenRouter config JSON.")
    ap.add_argument("--model", help="Override with a specific OpenRouter model id.")
    ap.add_argument("--json", action="store_true", help="Print JSON with model, text, usage and cost.")
    ap.add_argument("--dry-run", action="store_true", help="Resize and show the images without calling the API.")
    args = ap.parse_args()

    cfg_path = Path(args.config)
    # A clean clone has no live config. ``--dry-run`` still works by reading
    # the blank example so people can inspect images before adding a key.
    if args.dry_run and not cfg_path.exists() and cfg_path == DEFAULT_CONFIG:
        example = ROOT / "openrouter.config.example.json"
        if example.exists():
            cfg_path = example
    cfg = load_config(cfg_path)
    max_images = int(cfg.get("max_images", 4))
    max_side = int(cfg.get("max_image_side", 768))
    quality = int(cfg.get("jpeg_quality", 75))

    paths = [Path(p) for p in args.image]
    if len(paths) > max_images:
        print(f"Too many images: {len(paths)} > max_images {max_images}. Reduce the set first.", file=sys.stderr)
        return 2
    for p in paths:
        if not p.exists():
            print(f"Image not found: {p}", file=sys.stderr)
            return 2

    images = []
    image_info = []
    for p in paths:
        data_url, size, patches = prepare_image(p, max_side, quality)
        images.append({"type": "image_url", "image_url": {"url": data_url}})
        image_info.append({"file": str(p), "sent_size": list(size), "estimated_image_tokens": patches})

    if args.dry_run:
        print(json.dumps({"images": image_info, "max_side": max_side, "jpeg_quality": quality, "max_images": max_images}, indent=2))
        return 0

    key, source = resolve_key(cfg)
    if not key:
        print(
            "No OpenRouter API key configured. Paste your key into api_key in "
            f"{DEFAULT_CONFIG} (or set {cfg.get('api_key_env', 'OPENROUTER_API_KEY')}). "
            "The key is never printed. No request was sent.",
            file=sys.stderr,
        )
        return 2

    if args.model:
        models = [{"id": args.model, "label": args.model, "paid": not args.model.endswith(":free")}]
    else:
        models = list(cfg.get("models", []))
    if not models:
        print("No vision models configured.", file=sys.stderr)
        return 2

    base_url = str(cfg.get("base_url", "https://openrouter.ai/api/v1")).rstrip("/")
    url = base_url + "/chat/completions"
    headers = {
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
        "HTTP-Referer": "https://prism.local",
        "X-Title": str(cfg.get("app_name", "Prism")),
    }

    errors = []
    for m in models:
        model_id = m["id"]
        payload = {
            "model": model_id,
            "messages": [
                {"role": "system", "content": "You are Prism's precise visual design analyst. Describe visible evidence only; never invent."},
                {"role": "user", "content": [{"type": "text", "text": args.prompt}, *images]},
            ],
            "temperature": float(cfg.get("temperature", 0.2)),
            "max_tokens": int(cfg.get("max_tokens", 1400)),
            "usage": {"include": True},
        }
        try:
            r = requests.post(url, headers=headers, json=payload, timeout=(30, 180))
        except requests.RequestException as e:
            errors.append(f"{model_id}: network error: {type(e).__name__}")
            print(f"{model_id} -> network error; trying next.", file=sys.stderr)
            continue
        if r.status_code >= 400:
            detail = ""
            try:
                j = r.json()
                detail = str(j.get("error", {}).get("message", ""))[:300]
            except Exception:
                detail = r.text[:300]
            errors.append(f"{model_id}: HTTP {r.status_code}: {detail}")
            print(f"{model_id} -> HTTP {r.status_code}; trying next.", file=sys.stderr)
            continue
        body = r.json()
        choice = (body.get("choices") or [{}])[0]
        text = extract_text(choice.get("message", {}).get("content", ""))
        usage = body.get("usage") or {}
        cost = usd_cost(usage, m)
        result = {
            "requested_model": model_id,
            "answered_model": body.get("model") or model_id,
            "label": m.get("label", model_id),
            "paid": bool(m.get("paid")),
            "cost_usd": cost,
            "usage": usage,
            "images": image_info,
            "text": text,
        }
        if args.json:
            print(json.dumps(result, indent=2, ensure_ascii=False))
        else:
            print(f"model: {result['answered_model']} ({result['label']})")
            print(f"cost: ${cost:.6f}" if cost is not None else "cost: unknown (usage missing)")
            if usage:
                print(f"usage: {json.dumps(usage, ensure_ascii=False)}")
            print("\n--- answer ---\n")
            print(text)
        return 0

    print("All configured vision models failed:\n- " + "\n- ".join(errors), file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
