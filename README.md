# Prism

**An agentic creative studio.** The long-term idea is one place for a video editor, graphic designer, copywriter, motion-video designer and content calendar.

**What is built today:** the **video agent** (Remotion renderer + local AI voice + an agent operating brief) and the **graphics/editorial-cover system**. Copywriting, motion-design planning and a content calendar are roadmap items, not working modules yet.

**New here?** Follow the full clone-and-install guide: **[INSTALL.md](INSTALL.md)**. It covers Node, Python, FFmpeg, agent setup, manual commands, OpenRouter, local voice, Whisper and troubleshooting.

[![Prism sample](docs/samples/philosophy-01-hook.png)](docs/samples/philosophy-clarity.mp4)

> The sample above is **“Clarity Under Pressure”** — a 42.9 s vertical philosophy video made with the video agent. Watch it at [docs/samples/philosophy-clarity.mp4](docs/samples/philosophy-clarity.mp4). More clean stills are in [docs/samples](docs/samples/).

## Requirements

Prism is **not a click-and-run desktop app**. To run it you need:

1. **An agent** that can read files, run shell commands and write code — for example DeepSeek Harness, Claude Code, Codex, or another capable coding agent.
2. **Your own OpenRouter API key** for vision work (reading reference images and frames). The vision tool tries free vision models first; the example config also lists a cheap paid fallback. **No key or credits are included in this repo, and the author never pays for your usage.** You can remove the paid fallback from the config if you want free-only.
3. A machine with **Node.js 20.19+ / 22.13+ / 24+**, **Python 3.11+** (tested on 3.14), **FFmpeg**, and **Git**.
4. Optional local files for free voice and transcription: Kokoro model weights (download script included) and a Whisper model. These are not committed because they are large.

If you use another agent or another vision provider, you can adapt the tools — the agent brief and the code are included.

## What is inside

| Path | What it is |
| --- | --- |
| `prism-render/` | The Remotion/TypeScript renderer. Five strict plan components: `captions`, `zoom_punch`, `hook_card`, `doodle_draw`, `sticker_pop`. Commands: validate, frames, render, studio. |
| `prism-work/voice/` | Free local Kokoro 82M voice script and model downloader; 54 voices. |
| `prism-work/vision/` | OpenRouter vision helper: one image or a few frames at 768 px, returns text plus model and cost. |
| `prism-work/graphics/` | Editorial-cover compositor and graphics notes. |
| `prism-work/transcribe/` | Local faster-whisper word timings for captions. |
| `INSTALL.md` | Full setup for an agent or a plain terminal, including Windows/macOS/Linux commands. |
| `docs/PRISM_BRIEF.md` | The sanitized operating manual for the agent. Read this first. |
| `AGENTS.md` | Short orientation for a new coding agent. |
| `docs/samples/` | The philosophy-video sample, clean stills and its plan. |
| `references/templates/` | Sanitized style notes (video and graphic styles). No reference media is included. |

The repo deliberately does **not** include this project's private footage, voice notes, family/community photos, personal names, private reference downloads or live keys. The sample video uses the approved mountain footage and a synthetic AI voice; the editorial-cover portraits were kept out.

## Quick start (terminal)

Full instructions for a fresh machine, and for running through an agent, are in **[INSTALL.md](INSTALL.md)**. The short version:

```bash
git clone https://github.com/magetech904/Prism.git
cd Prism
```

If you are using an agent (Claude Code, Codex, DeepSeek Harness, Cursor, etc.), open the folder and give it the setup prompt from INSTALL.md. It should read [AGENTS.md](AGENTS.md), install dependencies and render the demo.

### 1. The renderer (video)

```powershell
cd prism-render
npm install
npm run validate -- samples/test-plan.json
npm run dev                 # Remotion Studio; previews every component
npm run render -- samples/test-plan.json   # writes out/test-plan.mp4
```

The bundled `samples/test-plan.json` is a **neutral 25 s demo** (animated gradient + synthetic demo voice, no personal media). Replace it with your own plan and source. A plan is a strict JSON file; `npm run validate` explains any errors in plain English.

To reproduce the featured sample style, use [docs/samples/philosophy-clarity-plan.json](docs/samples/philosophy-clarity-plan.json) with your own source; its original source footage is not included.

### 2. Vision (OpenRouter)

```powershell
copy openrouter.config.example.json openrouter.config.json
# paste your key into api_key (or set OPENROUTER_API_KEY)
python prism-work/vision/ask_vision.py --image "path/to/image.jpg"
python prism-work/vision/ask_vision.py --image frame1.jpg --image frame2.jpg --json
```

The tool tries the free vision models first and falls back only if they fail. See [prism-work/vision/README.md](prism-work/vision/README.md).

### 3. Voice (local, free)

```powershell
python prism-work/voice/download_models.py
python prism-work/voice/kokoro_tts.py --text "Your script." --voice af_heart --out my-voice.wav
```

See [prism-work/voice/README.md](prism-work/voice/README.md) for the voice list and the calm/energetic picks.

### 4. Word timings (Whisper)

```powershell
python -m pip install -r requirements.txt
python prism-work/transcribe/transcribe.py my-voice.wav --out my-voice-words.json
```

See [prism-work/transcribe/README.md](prism-work/transcribe/README.md). The first run downloads the `small.en` model unless you pass a local model path.

### 5. Graphics

```powershell
python prism-work/graphics/editorial_cover.py --help
```

The graphics module currently builds editorial covers with Pillow from a supplied portrait; fonts are read from the local Windows font directory. See [prism-work/graphics/README.md](prism-work/graphics/README.md).

## How Prism works

Prism is an agent-led workflow, not a fixed pipeline:

1. Read the brief and run the startup check (components in code vs the toolbox table).
2. Listen to the voice/script; find beats; pick a visual idea for each beat.
3. Choose a template or blend from `references/templates` (or invent a look).
4. Plan with **only the five built components**; validate the plan.
5. Render locally, sample frames, run the critic checklist, and revise up to three rounds.
6. Generate the voice locally (Kokoro) or use supplied audio; Whisper provides word timings.
7. Keep costs visible, stop at the cap, and never commit keys or personal media.

The full instructions, voice rules, critic loop and budget rules are in [docs/PRISM_BRIEF.md](docs/PRISM_BRIEF.md).

## Sample: “Clarity Under Pressure”

- **Format:** 1080×1920, 30 fps, 42.91 s, H.264/AAC
- **Voice:** local Kokoro `am_michael` (synthetic)
- **Visual style:** a blend of **Dark Brand Science** (dark navy/cyan concept look), **Midnight Trail** (mountain footage and two-per-effect rhythm) and **Black Screen Quote** (the dark quote card)
- **Source:** the approved mountain clips (soft 832×464, darkened/cooled) and no other people's footage
- **Checking:** plan validated; final visual pass passed hook, caption, effect, colour and editorial checks; the earlier cartoon stickers were removed after review.

The sample plan is [docs/samples/philosophy-clarity-plan.json](docs/samples/philosophy-clarity-plan.json), with [word timings](docs/samples/philosophy-words.json).

**Graphics sample:** [editorial-cover-demo.png](docs/samples/editorial-cover-demo.png) — a neutral `PRISM` / `DEMO NAME` cover built with the editorial-cover compositor from a gradient backdrop. Private portraits and the original editorial covers are not included.

## Security and privacy

- **No key is in this repo.** `openrouter.config.json` and `.env` are git-ignored; use the examples.
- **Never commit a key.** If a key is ever exposed, revoke it in OpenRouter and create a new one; check your spend limit.
- The public repo carries no personal names, emails, voice notes, raw footage, portraits, private reference videos or API keys.
- Reference media is **not** included; the template notes store technique only. Do not reuse other people's photos, footage or brand marks without permission.
- The video sample uses synthetic AI narration and approved footage; the stills are frames from that video.

## Contributors

- **magetech904** — creator, direction, scripts, footage, review and final approval.
- **Claude** (Anthropic) — AI collaborator.
- **DeepSeek** (DeepSeek) — AI collaborator.

Full credits: [CONTRIBUTORS.md](CONTRIBUTORS.md).

## License

Code in this repository is released under the **MIT License** — see [LICENSE](LICENSE). Bundled fonts are under their own OFL licences in `prism-render/public/fonts/licenses/`. Reference/template notes are technique notes, not a licence to reuse third-party media.

## Roadmap

- **Now:** video agent, Remotion renderer, local voice, vision helper, editorial-cover compositor, style templates.
- **Next:** copywriting module, motion-design planning, content-calendar module and a smoother multi-module agent workflow.
