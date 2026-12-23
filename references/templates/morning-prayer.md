# Morning Prayer

**Proposed template name:** `Morning Prayer` — rename it any time.

**Source:** [1000352152.mp4](../1000352152.mp4)

**Studied:** 21 December 2026  ·  **Kind:** reference video  ·  **Format:** 720x1280 (9:16), 30 fps, 20.1 s

**Mood:** calm, faithful, warm, reflective  ·  **Energy:** slow  ·  **Niche:** morning prayer / faith reflection / Monday vlog

**In one line:** A 20 s voice-led prayer over a dark warm moving background; large white text lands word by word.

> Method: local Whisper transcript, scene-cut detection (FFmpeg), CLIP frame tags and Windows OCR. No paid vision model was used. Cut speed and palettes are measured; caption placement and type feel are inferred from OCR/CLIP and should be checked against a few frames. Reference footage is not stored here — only these technique notes.

## Style note

- **Hook / opening:** Opens on 'Lord' at 0 s and goes straight into 'Lord, today is Monday, and I lift this day to you.' A 'Monday VLOG' label appears around 1-2 s. No title card or preamble.
- **Cut speed:** No cuts above the 0.30 scene threshold in 20.1 s. The background moves continuously (mean frame difference 11.9/255), so it is not a still. 30 fps.
- **Captions:** Large bright white text (#FEFEFD), OCR heights 74-110 px on a 720x1280 frame, set in the upper-middle (y about 472-700), one phrase per line. It appears word by word with the prayer and is the main visual, not a bottom subtitle. A separate 'Monday VLOG' label sits lower (y about 815 / 1118). No caption box.
- **Graphics / effects:** Dark, warm, moving background (mean RGB 60,50,35; luma 51) with brown/gold/black tones. Text is the visual; no hard-cut B-roll, cards, doodles or stickers detected. The background content is not clearly identifiable from tags; it reads as a calm morning/prayer scene.
- **Palette:** Near-black #070909, dark green #1E1F1E, brown #4F3F25, gold #7C623B and #B28D4F, white #F7F5F2; warm and dim.
- **Type feel:** Large, high-contrast white display type. CLIP suggests a serif at 1.5 s, but the exact face is not readable. The 'Monday VLOG' label is smaller and cream/gold on the warm field.
- **When things appear:** 0-2.8 s first line; 3.6-5.6 s thanks; 6.1-8.0 s 'guide my steps'; 8.1-9.9 s 'wisdom'; 10.5-14.4 s 'peace, courage and hope'; 15.0-18.0 s 'blessings, joy, success'; 18.9-19.0 s 'Amen'.
- **Why it works:** The words are the visual. White type on a dark gold field feels devotional and calm; text lands with the voice, and no cuts mean no distraction. It reads like a Monday-morning reset.

## Prism recipe (built pieces only)

- Use your own dark, warm, slow-moving footage as the source; no solid/gradient background generator is built.
- captions: word_highlight or bold_stack at upper or center; white text; active colour gold/amber or stay monochrome. Keep phrases to 2-4 words.
- Optional hook_card for a small 'MONDAY' label; no rapid cutting; one gentle zoom at most.
- colorGrade warm or soft; no music/sound hits (not built); the voice carries the piece.

## What has to be swapped or cannot be copied

- No solid/gradient background generator: you must supply dark warm footage.
- No separate 'Monday VLOG' label component; use hook_card or captions.
- The reference's custom upper-middle text position is approximated by captions positions; no free y-coordinate.
- No background music or sound design.

**Use it when:** Morning prayers, faith reflections, calm affirmations, Monday reset posts.

**Caution:** Twenty seconds of type with no cuts only works if the background is alive and the voice is clear. The reference is 720p; use 1080p source for a final vertical output.
