# Warm Product Promo

**Proposed template name:** `Warm Product Promo` — rename it any time.

**Source:** [4f98b8ec9cb07504b3ba645f9885fd3c.mp4](../4f98b8ec9cb07504b3ba645f9885fd3c.mp4)

**Studied:** 21 December 2026  ·  **Kind:** reference video  ·  **Format:** 576x1024, 25 fps, 50.9 s

**Mood:** confident, warm, polished  ·  **Energy:** fast  ·  **Niche:** AI product promo / creator tool

**In one line:** A claim-first product promo in a warm dark grade: big white captions, product UI and a link-in-bio close.

> Method: local Whisper transcript, scene-cut detection (FFmpeg), CLIP frame tags and Windows OCR. No paid vision model was used. Cut speed and palettes are measured; caption placement and type feel are inferred from OCR/CLIP and should be checked against a few frames. Reference footage is not stored here — only these technique notes.

## Style note

- **Hook / opening:** 'I did not edit this video, AI did.' at 0.15 s, then 'But why?'. A concrete, slightly shocking claim earns the next ten seconds.
- **Cut speed:** 25 cuts in 50.9 s; median shot 1.68 s; mean 1.96 s; first cut at 3.04 s.
- **Captions:** White kinetic captions that track the voiceover, 1-4 words at a time, placed at different heights. White with a dark shadow; some emphasis words are much bigger. OCR also catches product UI text, so exact caption counts are mixed with UI.
- **Graphics / effects:** Product UI and chat screenshots around 18-32 s, list-like UI cards, B-roll, a big before/after style claim around 33 s, and 'LINK IN BIO' at 45-46 s. No doodles. Watermark on screen.
- **Palette:** Near-black #171617, warm brown #3D3026 and #655647, taupe #9E8873, cream #DCD9C9; white captions.
- **Type feel:** Heavy white sans with a dark shadow; all-caps for emphasis. Inferred; UI strings use a normal app sans.
- **When things appear:** Claim hook 0-3 s; product UI 18-32 s; result claim 33-43 s; CTA 45-46 s.
- **Why it works:** The warm dark grade feels premium without being cold. The claim is specific, the product UI is the proof, and the captions keep the argument moving. The link-in-bio card is a clean ending.

## Prism recipe (built pieces only)

- hook_card: the claim, slam style, 1.8-2.2 s, cream text on a warm near-black bg.
- captions: word_highlight, 2-3 words, white text, warm amber accent, 88-96 px.
- Cut at 1.5-2.5 s between B-roll and any product/screens you supply; zoom_punch on the strongest claim.
- One closing hook_card with the action ('LINK IN BIO', 'COMMENT', etc.); no end-card component needed.
- colorGrade warm; palette near-black / warm brown / cream / one amber accent.

## What has to be swapped or cannot be copied

- Product UI screens need real screen footage; there is no UI-mockup component.
- 25 fps reference; Prism renders 30 fps.
- No music bed, sound hits or animated UI transitions; use hard cuts and zoom_punch.

**Use it when:** Product/tool promos, app demos, creator-tool launches where a warm, premium feel fits.

**Caution:** Very caption-dense; reduce word count for a calmer read.
