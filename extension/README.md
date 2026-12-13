# Lumi for Chrome

Reading helper for dyslexia: select text and tap ✦ (or Alt+L), right-click a page or an image, or click the toolbar icon.
Simplifies text, reads it aloud with word highlighting, answers questions, saves readings, and can restyle every site
with Lexend / Atkinson Hyperlegible / Comic Neue and extra spacing.

Set `SERVER_URL` in `config.js` to your deployed `lumi-proxy`, then `chrome://extensions` → Developer mode → Load unpacked → this folder.

## Languages

Choose English, മലയാളം, हिन्दी or தமிழ் on Lumi's home screen or in ⚙ Settings. Lumi then writes the easy version,
notices and answers in that language. Read aloud uses the computer's own voice when it has one for the language;
if not (Malayalam on most computers), the Lumi server makes the voice with Gemini TTS, which needs `GEMINI_API_KEY`
on the server (`npx wrangler secret put GEMINI_API_KEY`).

## Help for different needs

| Need | Feature |
|---|---|
| Memory (dementia, brain injury, ADHD) | **Remember for me**: deadline reminders at 9:00 the day before and on the day; pop-up, voice, screen flash |
| Numbers (dyscalculia) | **Numbers made real**: tap money, percentages or dates for notes and coins, boxes, "5 days left" |
| Attention (ADHD) | **Focus mode** (one part at a time, arrow keys) and **reading ruler** |
| Aphasia, intellectual disability | **Picture steps** in the notice reader |
| Writing, fine motor (dysgraphia, dyspraxia) | **Form buddy**: each box explained, speak your answer. Never submits; never helps with passwords or card numbers |
| Literal language (autism) | **Say it straight**: vague phrases explained honestly |
| Anxiety, overload | **Calm answer first**, details under "Tell me more" |
| Can't hear alerts | Reminders flash the screen and stay until dismissed |
