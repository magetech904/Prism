# Prism local voice — Kokoro 82M

Free, offline text-to-speech with Kokoro 82M (ONNX). Tested on Windows with Python 3.14.

## Install

```powershell
python -m pip install kokoro-onnx
python prism-work/voice/download_models.py
```

`download_models.py` fetches the free `kokoro-v1.0.onnx` and `voices-v1.0.bin` from the kokoro-onnx v1.0 release into `prism-work/voice/models/`. The weights are not committed.

## Use

```powershell
python prism-work/voice/kokoro_tts.py --list-voices
python prism-work/voice/kokoro_tts.py --text "Your script." --voice af_heart --out voice.wav
python prism-work/voice/kokoro_tts.py --text-file script.txt --voice af_bella --out voice.wav --speed 0.98 --json
```

It writes mono 24 kHz 16-bit WAV. `--speed` is 0.5–2.0. `--list-voices` prints all 54 voices; the full list is also in `voices.txt`.

## Suggested picks

- **Calm / warm:** `af_heart` (default), `am_michael`
- **Energetic:** `af_bella`, `am_puck`

## Speed on this machine

The 27.5 s benchmark took 40.7 s of generation (RTF 1.48) plus 5.8 s model load. Expect roughly 45–60 s to generate 30 s of speech on a 4-core CPU, depending on load. Shorter utterances vary (RTF 1.4–2.3 observed).

No network or paid service is used at generation time.
