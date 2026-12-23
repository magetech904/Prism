# Cream Tech Demo

**Proposed template name:** `Cream Tech Demo` — rename it any time.

**Source:** [e7a0564d12df8f8b8289e77cbdbe0bbc.mp4](../e7a0564d12df8f8b8289e77cbdbe0bbc.mp4)

**Studied:** 21 December 2026  ·  **Kind:** reference video  ·  **Format:** 576x1024, 30 fps, 54.3 s

**Mood:** calm, honest, practical  ·  **Energy:** slow-medium  ·  **Niche:** tech product demo

**In one line:** A continuous cream-toned product walkthrough: one take, question hook, captions and UI proof.

> Method: local Whisper transcript, scene-cut detection (FFmpeg), CLIP frame tags and Windows OCR. No paid vision model was used. Cut speed and palettes are measured; caption placement and type feel are inferred from OCR/CLIP and should be checked against a few frames. Reference footage is not stored here — only these technique notes.

## Style note

- **Hook / opening:** 'Why are you still paying every single month just for an email on your own domain?' at 0 s — a cost question.
- **Cut speed:** No hard cuts over 0.3 detected: one continuous screen recording / UI walkthrough for 54.3 s. The visual change comes from the UI itself.
- **Captions:** Large pale captions around the middle of the frame, 1-3 words, that track the narration; app/UI text also appears at the top. OCR's caption matching is mixed with UI strings.
- **Graphics / effects:** Continuous GitHub/product website UI, app screens, feature sections (mailbox, calendar, link, drive) and a pricing section. No title cards or doodles detected.
- **Palette:** Cream #F3F1EB, warm brown #624F45, rose beige #A38882, near-black #18181C, white #FCFDFD, peach #E0BCA4.
- **Type feel:** Clean sans; warm cream/light background with dark UI text; light captions with a dark edge. Inferred.
- **When things appear:** Question 0-4 s; UI tour 4-28 s; features 28-33 s; pricing 35-42 s; caveats/CTA 42-50 s.
- **Why it works:** The cream background feels friendly, not corporate. One continuous take makes the demo feel honest. The opening cost question gives a clear stake; captions keep the walkthrough readable at mute.

## Prism recipe (built pieces only)

- Use a single long screen recording as the source; no cuts if the UI is changing.
- Question hook as hook_card (typewriter/pop) or first caption; 2-3 s.
- captions: word_highlight, 2-3 words, dark text if on cream; for Prism's palette, choose a cream look and light footage.
- Calm medium energy; colorGrade soft or warm; 1 zoom_punch at the key feature.

## What has to be swapped or cannot be copied

- Screen recording is a footage source, not a component; you must supply it.
- No UI mockups, number counters or progress bars.
- Cream + dark text needs light footage/cards; a dark mountain clip cannot carry this exact look without a card layer.

**Use it when:** Calm product walkthroughs, tool demos, honest software explainers.

**Caution:** 54 s with no cuts only works if the UI is genuinely changing; otherwise it will feel static.
