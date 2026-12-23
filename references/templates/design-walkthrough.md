# Design Walkthrough

**Proposed template name:** `Design Walkthrough` — rename it any time.

**Source:** [69e423f29d9ad1e9d546ac4ee615d28a.mp4](../69e423f29d9ad1e9d546ac4ee615d28a.mp4)

**Studied:** 21 December 2026  ·  **Kind:** reference video  ·  **Format:** 576x1024, 30 fps, 40.9 s

**Mood:** calm, practical, clear  ·  **Energy:** slow-medium  ·  **Niche:** design/AI workflow tutorial

**In one line:** A calm, screen-led design tutorial that lets the work be seen: few cuts, numbered tips, white captions.

> Method: local Whisper transcript, scene-cut detection (FFmpeg), CLIP frame tags and Windows OCR. No paid vision model was used. Cut speed and palettes are measured; caption placement and type feel are inferred from OCR/CLIP and should be checked against a few frames. Reference footage is not stored here — only these technique notes.

## Style note

- **Hook / opening:** 'Here's how I took a design from this to this using a few tricks.' at 0 s; before/after is the visual hook.
- **Cut speed:** Only 5 cuts in 40.9 s; median shot 6.65 s; mean 6.81 s; first cut at 2.47 s. Long screen holds are the point.
- **Captions:** White captions that track narration at the middle/lower-middle, 1-3 words, plus UI text. OCR's caption matching is mixed with GitHub/UI strings.
- **Graphics / effects:** GitHub README/skill pages, design tool/website UI, numbered 'tip' labels, before/after website designs, and a final comment CTA. No doodles.
- **Palette:** Near-black #100E14, white #F7F8F9, dark brown #3F2927, deep blue #243F72, bright blue #4284C2.
- **Type feel:** Bold white sans captions; clean app UI; blue accent links.
- **When things appear:** Before/after 0-4 s; tip 1 around 5-11 s; tip 2 around 12-20 s; tip 3 around 21-28 s; close/comment CTA around 32-36 s.
- **Why it works:** The long holds let the viewer read the UI. Numbered tips give structure. The calm voice and single blue accent make it feel trustworthy rather than hype.

## Prism recipe (built pieces only)

- Use a real screen recording as the source footage; cut only at section changes (2-6 s holds).
- hook_card: 'BEFORE / AFTER' or 'TIP 1' labels, slide or pop, 1.3-1.8 s.
- captions: word_highlight, 2-3 words, white on dark UI; keep captions away from the important UI area.
- Palette: near-black, white, blue accent; colorGrade cool.
- Use 2-4 zoom_punch moments at key reveals; no rapid cuts.

## What has to be swapped or cannot be copied

- Screen recording/UI is a footage source, not a built effect; you must supply it.
- No before/after wipe, progress bar or browser mockup.
- No music or sound design.

**Use it when:** Design tutorials, tool walkthroughs, AI workflows, anything where the screen is the proof.

**Caution:** Needs 30-60 s of good screen footage; without it this template has no visual engine.
