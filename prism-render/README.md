# Prism Render

Strict JSON plan → vertical video: **1080×1920, 30 fps, H.264/AAC**. Built with Remotion and TypeScript. This folder is the video renderer used by the Prism video agent.

## Commands

Run from `prism-render/`:

```powershell
npm install
npm run validate -- samples/test-plan.json
npm run frames -- samples/test-plan.json 1.6,8.8,26.5,34.8
npm run render -- samples/test-plan.json
npm run dev
```

| Command | What it does |
| --- | --- |
| `validate` | Checks a plan and prints plain-English errors. Exit 0 = valid. |
| `frames` | Renders PNG stills into `out/frames/` at the given seconds. |
| `render` | Validates, then writes `out/<plan-name>.mp4` with sound. |
| `dev` | Opens Remotion Studio with the plan and each component preview. |

The first render downloads a headless Chrome. If that is blocked, run `npx remotion browser ensure` once. Rendering also needs permission to read local files; a restrictive sandbox can block it.

## What is built

Only five components, each in `src/components/` with its own strict settings schema:

- `captions` — word-by-word captions; active word in the accent colour; styles `word_highlight`, `bold_stack`, `clean`.
- `zoom_punch` — a push-in on the footage and smooth return.
- `hook_card` — full-frame card; styles `slam`, `slide`, `pop`, `typewriter`.
- `doodle_draw` — hand-drawn shapes: arrows, circles, underlines, stars, sparkles, zigzags, checks.
- `sticker_pop` — SVG/emoji sticker that pops in, with an exit animation.

Not built: transitions, shake, sound hits, music ducking, progress bars, end cards, lower thirds as a separate effect, photo motion, number counters, step flows, and a `color_grade` event. A plan-level `meta.colorGrade` (`warm`, `cool`, `punchy`, `soft`) does exist.

## Plan shape

A plan has exactly three top-level keys: `meta`, `events`, and optionally `words`. Unknown keys and settings are rejected, so a typo never silently does nothing.

```json
{
  "meta": {
    "source": "source/sample-25s.mp4",
    "start": 0,
    "end": 25,
    "size": {"width": 1080, "height": 1920},
    "fps": 30,
    "palette": {"bg": "#07151F", "accent": "#F0C36A", "text": "#F7F3E8", "alt": "#57D8E6"},
    "font": "Bricolage Grotesque",
    "colorGrade": "cool"
  },
  "words": "test-words.json",
  "events": [
    {"t": 0, "dur": 2.1, "type": "hook_card", "props": {"text": "MAKE IT\nCLEAR.", "style": "slam"}}
  ]
}
```

Notes:

- Source videos live in `public/source/`; reference them as `source/file.mp4`. The source keeps its own audio.
- A source shorter than 1920 px tall gets a soft-footage warning. Use vertical 1080×1920 originals where possible.
- Captions read timings from `words`, a JSON list of `{word, start, end}` objects (Whisper shape).
- The renderer is layered by component type: footage/zoom → captions → cards → doodles → stickers.

## Files

```
samples/test-plan.json     neutral 25s demo plan
samples/test-words.json    demo word timings
public/source/sample-25s.mp4  neutral gradient + synthetic demo voice
public/samples/            preview backdrop
public/fonts/              Bricolage Grotesque, Anton, Instrument Serif + OFL licences
public/stickers/           compass-rose.svg, eyes-pop.svg, light-spark.svg
src/components/<name>.tsx  component, schema, preview and validator
src/lib/                   easing, colours, safe area, fonts, plan schema, registry
src/cli/                   validate / render / frames commands
src/PlanComposition.tsx    mounts plan events on the timeline
src/Root.tsx               Remotion compositions
```

The bundled 25 s sample is synthetic (animated gradient plus AI demo voice), not personal footage. Replace it with your own source and plan. The source for the featured video in `docs/samples/` is not included; the plan is available at `docs/samples/philosophy-clarity-plan.json`.

## License

Code in this folder is MIT. Fonts keep their OFL licences in `public/fonts/licenses/`.
