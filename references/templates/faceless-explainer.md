# Faceless Explainer

**Proposed template name:** `Faceless Explainer` — rename it any time.

**Source:** [0310ae5fe646d07cc12aa3ff103a8fba.mp4](../0310ae5fe646d07cc12aa3ff103a8fba.mp4)

**Studied:** 21 December 2026  ·  **Kind:** reference video  ·  **Format:** 576x1024, 30 fps, 59.4 s

**Mood:** practical, urgent, encouraging  ·  **Energy:** fast  ·  **Niche:** faceless creator advice / scripting and editing

**In one line:** Fast, dark, faceless tutorial where big white kinetic words carry a practical lesson.

> Method: local Whisper transcript, scene-cut detection (FFmpeg), CLIP frame tags and Windows OCR. No paid vision model was used. Cut speed and palettes are measured; caption placement and type feel are inferred from OCR/CLIP and should be checked against a few frames. Reference footage is not stored here — only these technique notes.

## Style note

- **Hook / opening:** A direct question in the first five seconds: can you script, film and edit a viral video without showing your face or speaking to camera? It answers 'Yes, but...' and starts teaching.
- **Cut speed:** 40 cuts in 59.4 s; median shot 1.1 s; mean 1.45 s; first cut at 0.87 s; 4 cuts before 2 s.
- **Captions:** Large white captions that track the voiceover. OCR shows 1-3 words at a time, moving between the upper, middle and lower-middle of the frame rather than sitting in one fixed subtitle band. Bold sans, all-caps emphasis, white with a dark shadow.
- **Graphics / effects:** Screen recordings and screenshots of chat/AI-tool UI and a TikTok profile, mixed with dark B-roll. No hand-drawn doodles detected. Watermark at the bottom; not part of the style.
- **Palette:** Near-black #070708 (dominant), warm brown #583D2D, pale sage #D1DAD3, teal #60797B, amber #C1895C; white captions.
- **Type feel:** Bold sans, white, heavy; all-caps for emphasis. Inferred from OCR and CLIP; verify if exact weight matters.
- **When things appear:** Question hook 0-5 s; AI-tool UI insert around 36-47 s; TikTok profile insert around 54 s; captions throughout; close around 55-59 s.
- **Why it works:** The question creates a promise and the answer is practical. Big changing captions, constant cuts and real UI screenshots keep the eye busy without a face. Dark footage makes white text pop.

## Prism recipe (built pieces only)

- hook_card: a question as the opening card (slam or typewriter), 1.8-2.2 s; then let the voice answer.
- captions: bold_stack or word_highlight, 2-3 words, white text, active word in the palette accent, 90-100 px.
- Cut every 1-1.5 s between your own footage, built cards and any screen recordings you can supply.
- Palette: near-black background, white text, one teal accent, one warm amber; colorGrade cool or soft for screen-heavy footage.
- Use zoom_punch on a strong claim; cap it at two uses.

## What has to be swapped or cannot be copied

- Chat/AI-tool UI and TikTok profile screens are not a component: use real screen footage you record, or a hook_card with the same words.
- No music bed, sound hits or transition effects: cut on the beat and use hard cuts.
- The reference's single-word kinetic motion cannot be fully copied: captions shows 2-4 words at a time, and hook_card can carry individual emphasis words.

**Use it when:** Faceless how-to, tool news, creator advice, AI workflow videos with a voiceover.

**Caution:** Dense for a 30-second cut: 40 cuts is a lot. Prune to the strongest 8-12 cuts.
