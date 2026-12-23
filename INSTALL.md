# Install and run Prism

This is the full setup guide for a fresh machine. It covers **both** ways to run Prism:

- **With an agent** (Claude Code, Codex, DeepSeek Harness, Cursor, or any agent with shell access).
- **Manually** in a terminal / `cmd` / PowerShell.

Prism is **not** an `.exe` installer. You clone the code, install the local tools, and let an agent (or yourself) drive the renderer, voice and vision tools. The video renderer, local voice and graphics tools run on your own machine. **You bring your own OpenRouter key for vision**; no key is included and the author does not pay for your usage.

---

## What you need

| Tool | Why | Check |
| --- | --- | --- |
| Git | Clone the repo | `git --version` |
| Node.js **20.19+ / 22.13+ / 24+** | Remotion renderer | `node -v` |
| Python **3.11+** (tested on 3.14) | Voice, transcription, vision, graphics | `python --version` or `py --version` |
| FFmpeg + ffprobe | Media trimming, audio, probing | `ffmpeg -version` |
| An agent with shell access | Runs the brief, plans, edits and checks the work | e.g. Claude Code, Codex, DeepSeek Harness |
| An OpenRouter API key | Vision/image analysis; optional paid vision fallback | [openrouter.ai/keys](https://openrouter.ai/keys) |

Install URLs: [Node.js](https://nodejs.org/), [Python](https://www.python.org/downloads/), [Git](https://git-scm.com/downloads), [FFmpeg](https://ffmpeg.org/download.html).

> **Only the vision helper needs OpenRouter.** Rendering, local Kokoro voice and graphics work without an OpenRouter key. The vision helper uses the key when you ask it to read reference images or frames.

---

## 1. Clone

```bash
git clone https://github.com/magetech904/Prism.git
cd Prism
```

No Git? On GitHub choose **Code → Download ZIP**, extract it, then open a terminal in that folder. Git is still recommended.

On Windows, `cmd` and PowerShell both work. Commands below use `python`; on Windows you may need `py` instead (for example `py -m pip ...`). On macOS/Linux, use `python3` if `python` is not found.

---

## 2. Option A — let an agent set it up

Prism is designed to be operated by an agent that can read files and run commands. Start your agent inside the cloned folder, then give it this prompt:

```text
Read AGENTS.md, INSTALL.md and docs/PRISM_BRIEF.md in this repo.
Set up Prism on this machine:
1. Check Node, Python and FFmpeg versions and tell me if anything is missing.
2. Install the Node dependencies in prism-render and the Python dependencies from requirements.txt.
3. Copy openrouter.config.example.json to openrouter.config.json if it is missing. Do not ask me to paste my key into chat; tell me where to put it later.
4. Validate and render the bundled 25s demo, then tell me the exact output path.
5. Tell me which steps are blocked until I add my own OpenRouter key.

Do not commit my key. Do not pay for any service. Keep all work local.
```

The agent should read [AGENTS.md](AGENTS.md) and [docs/PRISM_BRIEF.md](docs/PRISM_BRIEF.md) first. It may ask permission to install packages and run local commands — approve those if you trust it.

Examples of starting an agent:

- **Claude Code:** `claude` inside the folder (or open the folder in the app).
- **Codex CLI:** `codex` inside the folder.
- **DeepSeek Harness / another agent:** open the folder, then paste the prompt above.
- **Cursor / VS Code agents:** open the folder and use its agent/chat with the same prompt.

If your agent uses a different model provider, it can still run Prism. Only the vision helper is configured for OpenRouter; you can replace it with another vision provider if you prefer.

---

## 3. Option B — install manually

### 3a. Install the video renderer

Run from the repo root:

```bash
cd prism-render
npm install
npm run validate -- samples/test-plan.json
npm run render -- samples/test-plan.json
npm run dev
```

- `npm run render -- samples/test-plan.json` writes `prism-render/out/test-plan.mp4`.
- `npm run dev` opens Remotion Studio (component previews).
- Run the commands from `prism-render/`, not the repo root.

If `npm install` is not recognised, install Node.js and reopen the terminal. If the first render is blocked while downloading Chrome, run once:

```bash
npx remotion browser ensure
```

### 3b. Install the Python tools

From the repo root:

```bash
python -m venv .venv
```

Activate the virtual environment:

```powershell
# Windows PowerShell
.\.venv\Scripts\Activate.ps1
```

```bat
:: Windows cmd
.venv\Scripts\activate.bat
```

```bash
# macOS / Linux
source .venv/bin/activate
```

If PowerShell blocks activation, either allow scripts for this terminal only:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\.venv\Scripts\Activate.ps1
```

or use `cmd` with `.venv\Scripts\activate.bat`.

Then install:

```bash
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
```

This installs `kokoro-onnx`, `faster-whisper`, Pillow and requests. Large model weights are **not** included and download separately.

### 3c. Check FFmpeg

```bash
ffmpeg -version
ffprobe -version
```

If either is missing:

- **Windows (Chocolatey):** `choco install ffmpeg -y`
- **Windows (winget):** `winget install Gyan.FFmpeg`
- **macOS:** `brew install ffmpeg`
- **Ubuntu/Debian:** `sudo apt-get update && sudo apt-get install -y ffmpeg`

### 3d. Add your OpenRouter key (vision only)

If you only want to render and use local voice, skip this step.

1. Create a key at [openrouter.ai/keys](https://openrouter.ai/keys).
2. Copy the example:

```bash
# Windows cmd
copy openrouter.config.example.json openrouter.config.json

# PowerShell, macOS, Linux
cp openrouter.config.example.json openrouter.config.json
```

3. Open `openrouter.config.json` and put your key in `api_key`. Never paste it into chat or commit it.
4. Alternatively set the environment variable:

```powershell
# PowerShell (current session only)
$env:OPENROUTER_API_KEY = "your-key-here"
```

```bash
# macOS / Linux
export OPENROUTER_API_KEY="your-key-here"
```

`openrouter.config.json` and `.env` are git-ignored. The example tries free vision models first and has a paid fallback; remove the paid entry if you want free-only.

Test:

```bash
python prism-work/vision/ask_vision.py --image "path/to/image.jpg" --dry-run
python prism-work/vision/ask_vision.py --image "path/to/image.jpg"
```

### 3e. Download the free local voice

```bash
python prism-work/voice/download_models.py
python prism-work/voice/kokoro_tts.py --list-voices
python prism-work/voice/kokoro_tts.py --text "Your script." --voice af_heart --out my-voice.wav
```

The download is about 350 MB. Generation runs on CPU; a 30 s voice can take 45–60 s depending on the machine.

### 3f. Optional: word timings for captions

```bash
python prism-work/transcribe/transcribe.py my-voice.wav --out my-voice-words.json
```

The first run downloads the `small.en` Whisper model unless you pass a local model folder with `--model`. The output is the `{word, start, end}` JSON used by `captions`. If you place the voice after an intro card, add that intro length to the word timings (or shift them in the plan).

### 3g. Graphics (optional)

```bash
python prism-work/graphics/editorial_cover.py --help
python prism-work/graphics/editorial_cover.py --photo portrait.jpg --out cover.png --brand "YOUR BRAND" --name "Full Name" --variant classic
```

This uses Pillow and the local Windows font directory (`C:/Windows/Fonts`). It is tested on Windows; on another OS change the font paths at the top of the script. Use portraits only with permission.

---

## 4. First full check

From the repo root:

```bash
cd prism-render
npm run validate -- samples/test-plan.json
npm run render -- samples/test-plan.json
cd ..
python prism-work/vision/ask_vision.py --image docs/samples/philosophy-01-hook.png --dry-run
```

Expected:

- Plan validates as **1080x1920, 30 fps, 25.00s (750 frames)**.
- `prism-render/out/test-plan.mp4` is written.
- The vision dry-run reports the image size and estimated tokens without sending a request.

The bundled demo is a neutral animated gradient with a synthetic voice. The featured sample video is in `docs/samples/`; its original source footage is not included.

---

## 5. Run Prism on a real job

1. Put your footage in `prism-render/public/source/` (vertical 1080×1920 is best).
2. Put your voice/audio there too, or generate one with `kokoro_tts.py`.
3. Generate word timings with `transcribe.py`.
4. Ask your agent to follow [docs/PRISM_BRIEF.md](docs/PRISM_BRIEF.md): choose a template, write a plan with only the five built components, validate it, render it, extract frames, and run the critic checklist.
5. Read the plan shape in [prism-render/README.md](prism-render/README.md) if you are writing plans by hand.

The agent's job is not just to run commands; it reads the brief, chooses a style, writes the plan and checks the result. That is why the repo includes the brief and `AGENTS.md`.

---

## 6. Troubleshooting

| Symptom | Fix |
| --- | --- |
| `npm` / `node` not recognised | Install Node.js 20+ and reopen the terminal. |
| `python` not recognised | Try `py` on Windows or `python3` on macOS/Linux. |
| PowerShell blocks `Activate.ps1` | Use `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass`, or use `cmd` with `.venv\Scripts\activate.bat`. |
| `Cannot find module` in `prism-render` | Run `npm install` in `prism-render` again. |
| Remotion download/Chrome error | Run `npx remotion browser ensure` once, then retry. |
| `ffmpeg` not found | Install FFmpeg (see 3c) and reopen the terminal. |
| OpenRouter 401 | Key is missing/wrong; check `openrouter.config.json` or `OPENROUTER_API_KEY`. |
| OpenRouter 429/503 | Free model is rate-limited; wait or use the paid fallback (or change models). |
| `No module named kokoro_onnx` | Activate `.venv` and run `pip install -r requirements.txt`. |
| Voice model download slow | The models are ~350 MB; rerun `download_models.py` and keep the terminal open. |
| Graphics font error | The cover script expects Windows fonts; change the `FONTS`/font paths at the top of `editorial_cover.py`. |
| Captions missing | Check `words` path is relative to the plan and timings fall inside the video. If an intro delays the voice, shift the timings. |
| Render too soft | Use a vertical 1080×1920 source; the current footage/sample is softer than 1080p. |

---

## 7. Security checklist

- Never commit `openrouter.config.json` or `.env`.
- Never paste a key into chat, an issue, a screenshot or a commit.
- If a key is exposed, **revoke it** at OpenRouter, create a new one, and set a spend limit.
- Keep private footage, voice notes, portraits and reference downloads out of the repo.
- The public repo ships **no** API key and no credits.
