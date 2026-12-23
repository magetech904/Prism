# Prism transcription — word timings

`transcribe.py` uses **faster-whisper** to turn a voice recording into word timings for the `captions` component.

## Install

From the repo root, after the Python environment is set up (see [INSTALL.md](../../INSTALL.md)):

```powershell
python -m pip install -r requirements.txt
```

The default `small.en` model downloads automatically on first use. To avoid the download, pass a local model directory with `--model`.

## Use

```powershell
python prism-work/transcribe/transcribe.py voice.wav --out voice-words.json
python prism-work/transcribe/transcribe.py voice.wav --model small.en --language en --out voice-words.json
python prism-work/transcribe/transcribe.py voice.wav --model C:\path\to\whisper-model --out voice-words.json
```

The output is a JSON list of `{word, start, end}` objects. In a plan, set `"words": "voice-words.json"` (relative to the plan) and the `captions` event reads it. Timings are relative to the audio file; add your intro offset when you shift the voice in the source video.

The tool does not upload audio to a service; it runs locally. CPU `int8` is the default and works without a GPU, but larger models are slower. `small.en` is a good balance for English vertical videos.
