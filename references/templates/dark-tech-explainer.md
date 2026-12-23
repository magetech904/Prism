# Dark Tech Explainer

**Proposed template name:** `Dark Tech Explainer` — rename it any time.

**Source:** [614c29d5d9b9fe24739bfa06ee28eedb.mp4](../614c29d5d9b9fe24739bfa06ee28eedb.mp4)

**Studied:** 21 December 2026  ·  **Kind:** reference video  ·  **Format:** 576x1024, 30 fps, 53.6 s

**Mood:** dark, urgent, hyped  ·  **Energy:** very fast intro, medium body  ·  **Niche:** AI/tech news explainer

**In one line:** A near-black navy tech explainer: hyper-fast opening, white captions, UI proof and big counts.

> Method: local Whisper transcript, scene-cut detection (FFmpeg), CLIP frame tags and Windows OCR. No paid vision model was used. Cut speed and palettes are measured; caption placement and type feel are inferred from OCR/CLIP and should be checked against a few frames. Reference footage is not stored here — only these technique notes.

## Style note

- **Hook / opening:** Opens mid-claim at 0.09 s: 'One person just gave everyone on the planet a free team of 71 AI helpers.' The first two seconds contain about ten cuts.
- **Cut speed:** 22 cuts in 53.6 s; median shot 0.47 s; mean 2.33 s; first cut at 0.23 s; 10 cuts before 2 s. The intro is a rapid burst; later UI segments hold longer.
- **Captions:** White text on dark that tracks the voiceover, typically 1-3 words; OCR is confused by the GitHub UI text, so caption placement is mixed. White/dark high contrast; likely bold sans with shadow.
- **Graphics / effects:** GitHub README/repo screens, lists of tools, big counts ('71 helpers', '314 skills'), and a fast-title opening. The UI is the proof. Pink accent appears in the palette.
- **Palette:** Near-black navy #0A1016 (about 59%), deep blue #0E1820, slate #2D4250, white #E9E7E7, magenta #9F4068.
- **Type feel:** Heavy white sans, all-caps counts, UI monospace in screenshots. Inferred.
- **When things appear:** Hyper-cut intro 0-3 s; GitHub UI around 22-50 s; closing 50-53 s.
- **Why it works:** The early burst creates urgency; the dark navy feels technical; the UI screenshots are the evidence; repeating the big numbers makes the value concrete.

## Prism recipe (built pieces only)

- Cut 4-6 times in the first 2 s across fast shots/cards; then settle to 2-3 s holds.
- hook_card: the claim as a fast slam or pop, 1.3-1.8 s; big number card later.
- captions: word_highlight, 2 words, white, pink accent.
- Palette: near-black navy, white, one magenta/pink accent; colorGrade punchy.
- Use real screen footage for proof; hard cuts between UI and cards.

## What has to be swapped or cannot be copied

- GitHub/UI screens and code need real screen recordings.
- Number counter and progress bar are not built; use static hook_cards with the number.
- No sound hits or music ducking.

**Use it when:** Tech launches, AI tool news, coding products, hype explainers.

**Caution:** The 0.47 s median is extreme; 4-6 opening cuts in Prism is already punchy.
