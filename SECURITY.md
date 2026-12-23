# Security and privacy

## API keys

- This repository contains **no OpenRouter API key** and no other credentials. The author's key is not included and is not used to fund anyone else's work.
- Users must supply their own key in `openrouter.config.json` (`api_key`) or the `OPENROUTER_API_KEY` environment variable. `openrouter.config.json` and `.env` are git-ignored.
- OpenRouter usage is billed to the user's own account. Free vision models are tried first; remove the paid fallback in `openrouter.config.json` if you want free-only.
- Never paste a key into a chat, issue, commit or screenshot. If a key is exposed, revoke it in OpenRouter, create a new one, and set a spend limit.
- The vision helper never prints the key. It reports only model, token usage and cost.

## Personal data

This public repository intentionally excludes:

- private footage, audio/voice notes and attachments;
- portraits and community/family photos;
- personal names, emails and home-directory paths;
- private reference video/graphic downloads and raw OCR/vision outputs.

Template notes in `references/templates/` describe techniques only. Do not reuse another person's likeness, footage or brand mark without permission.

## Reporting

If you find a security issue in this repository, open a private report to the repository owner rather than a public issue. Do not include secrets in the report.
