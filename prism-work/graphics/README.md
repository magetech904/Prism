# Prism graphics — editorial covers

`editorial_cover.py` builds an editorial cover from a supplied portrait, using the **Off-White Editorial Cover** style notes in `references/templates/cream-ink-poster.md`.

```powershell
python prism-work/graphics/editorial_cover.py --photo portrait.jpg --out cover.png --brand "YOUR BRAND" --name "Full Name" --variant classic
```

Variants: `classic` (cover story on the left) or `street` (story in the right-hand negative space).

Notes:

- This is a Pillow compositor, not an AI image generator. It preserves the supplied photo and adds typography.
- Fonts are read from `C:/Windows/Fonts` (Bodoni MT, Garamond, French Script MT, Arial); it is tested on Windows. For other systems, change the font paths at the top of the script.
- Use only photos you have permission to publish. The public repo deliberately includes no portrait samples from private work.
- The style notes cover the layout, palette, type, editable slots and animation ideas.

The old grouped graphic style notes are in `references/templates/` (`product-ad-card.md`, `parody-ad-poster.md`, `celebration-flyer.md`, `cream-ink-poster.md`).
