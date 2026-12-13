# Lumi proxy

A tiny Cloudflare Worker that holds the AI keys, so the Lumi Android app and the Chrome extension work with no key.

| Route | Body | Returns |
|---|---|---|
| `POST /simplify` | `{text, level}` | `{title, simplified, keyTerms}` |
| `POST /ask` | `{context, question, level}` | `{answer}` |
| `POST /read-image` | `{image (base64), mime}` | `{text}` |
| `GET /health` | | which providers are set up |

Groq first, Gemini as fallback (images: Gemini first). Each install sends a random `X-Lumi-Device` id; it is limited to 40 requests a minute.

## Deploy (free Cloudflare account)

```bash
npm install
npx wrangler login                       # opens the browser once
npx wrangler secret put GROQ_API_KEY     # paste a NEW Groq key
npx wrangler secret put GEMINI_API_KEY   # optional: fallback + reading images
npx wrangler deploy                      # prints https://lumi-proxy.<you>.workers.dev
```

Then point the clients at it:

- Android: `flutter build apk --release --dart-define=LUMI_SERVER=https://lumi-proxy.<you>.workers.dev`
- Chrome: set `SERVER_URL` in `lumi-extension/config.js`

Tests: `npm test`
