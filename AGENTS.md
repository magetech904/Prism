# AGENTS.md — quick orientation for a coding agent

You are working on **Prism**, an agentic creative studio. Read [INSTALL.md](INSTALL.md) for setup, then [docs/PRISM_BRIEF.md](docs/PRISM_BRIEF.md) before planning any video/graphic work; it is the operating manual (startup check, voice, templates, critic loop, budgets).

## Current state

- **Working:** video agent in `prism-render/`, local Kokoro voice in `prism-work/voice/`, OpenRouter vision helper in `prism-work/vision/`, Whisper word timings in `prism-work/transcribe/`, editorial-cover compositor in `prism-work/graphics/`, style notes in `references/templates/`.
- **Not built yet:** copywriting, motion-design planning, content calendar, transitions, music/ducking, sound hits, progress bars, end cards.

## Rules for agents

1. **Never commit or print secrets.** No OpenRouter key is in this repo. Ask the user to put their own key in `openrouter.config.json` (git-ignored) or `OPENROUTER_API_KEY`; the author does not fund their usage.
2. **Use only what exists.** The renderer supports exactly five components: `captions`, `zoom_punch`, `hook_card`, `doodle_draw`, `sticker_pop`. Don't promise unbuilt effects.
3. **Startup check before work.** List the components in `prism-render/src/components` and compare with section 15 of the brief; state any mismatch.
4. **Validate every plan** with `npm run validate -- <plan.json>` before rendering.
5. **Check the render.** Sample frames, inspect them, run the critic checklist from section 9, and revise up to three rounds.
6. **Do not add personal media or names.** The repo is public. Use synthetic/approved samples; keep private footage, voices, portraits, brands and reference downloads out.
7. **No paid calls without a cap.** Local voice, Whisper, FFmpeg and rendering are free. Vision uses the user's OpenRouter key and tries free models first. Log any spend.
8. **Keep it honest.** If something is not implemented, say so in plain words; don't invent results.

## Useful commands

```powershell
cd prism-render
npm run validate -- samples/test-plan.json
npm run dev
npm run render -- samples/test-plan.json
npm run frames -- samples/test-plan.json 1.6,8.8,26.5,34.8
```

```powershell
python -m pip install -r requirements.txt
python prism-work/voice/kokoro_tts.py --text "..." --voice af_heart --out voice.wav
python prism-work/transcribe/transcribe.py voice.wav --out voice-words.json
python prism-work/vision/ask_vision.py --image path/to/image.jpg
python prism-work/graphics/editorial_cover.py --help
```
