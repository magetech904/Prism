from pathlib import Path
import sys
import requests

out_dir = Path(__file__).resolve().parent / "models"
out_dir.mkdir(parents=True, exist_ok=True)

files = [
    (
        "kokoro-v1.0.onnx",
        "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx",
    ),
    (
        "voices-v1.0.bin",
        "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin",
    ),
]

headers = {"User-Agent": "Prism-local-voice/1.0"}

for name, url in files:
    target = out_dir / name
    part = out_dir / (name + ".part")
    if target.exists() and target.stat().st_size > 0:
        print(f"already present: {target} ({target.stat().st_size} bytes)", flush=True)
        continue
    print(f"downloading {name} ...", flush=True)
    with requests.get(url, headers=headers, stream=True, timeout=(30, 120)) as r:
        r.raise_for_status()
        total = int(r.headers.get("content-length") or 0)
        got = 0
        last_report = 0
        with open(part, "wb") as f:
            for chunk in r.iter_content(chunk_size=1024 * 1024):
                if not chunk:
                    continue
                f.write(chunk)
                got += len(chunk)
                if got - last_report >= 20 * 1024 * 1024 or (total and got >= total):
                    pct = (100 * got / total) if total else 0
                    print(f"  {name}: {got/1048576:.1f} MB" + (f" / {total/1048576:.1f} MB ({pct:.0f}%)" if total else ""), flush=True)
                    last_report = got
    part.replace(target)
    print(f"done: {target} ({target.stat().st_size} bytes)", flush=True)
