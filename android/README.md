# ✦ Lumi — a reading helper for dyslexia, in every Android app

A floating bubble sits on top of any app. Tap it to **simplify** the text you selected (or the whole
screen), **scan** text inside images/PDFs, **hear it read aloud** with word-by-word highlighting,
and **ask questions** about it. Readings can be saved to a library.

## Ways to use it
| Where | How |
|---|---|
| Any app | Tap the ✦ bubble → *Simplify selected text / this screen* |
| Images, scanned PDFs | ✦ bubble → *Scan screen* (on-device ML Kit OCR, Android 11+) |
| Chrome, PDFs, messages | Select text → **Simplify with Lumi** in the selection menu |
| Real world | Home → Camera (signs, letters, textbooks) |

## Tech
- **Flutter** UI + **Kotlin** `AccessibilityService` that hosts the bubble (`TYPE_ACCESSIBILITY_OVERLAY`,
  no "draw over apps" permission), reads selected/on-screen text and takes screenshots.
- `PROCESS_TEXT` activity for the system text-selection menu.
- **Gemini** for simplification (reading level setting), key-word explanations and Q&A.
- **ElevenLabs** `with-timestamps` TTS for word highlighting; falls back to the offline phone voice.
- **ML Kit** text recognition on device.
- Dyslexia-friendly typography: Lexend / Atkinson Hyperlegible / Comic Neue, letter/word/line spacing, colour themes.

## Run
```bash
flutter run --dart-define=GEMINI_API_KEY=xxx --dart-define=ELEVENLABS_API_KEY=yyy
```
(or paste the keys in the app's Settings tab)

Then on the phone: Lumi home → **Turn on** → Accessibility → *Lumi reading bubble* → On.
On Android 13+ sideloaded apps may first need: App info → ⋮ → *Allow restricted settings*.

## Code map
- `android/app/src/main/kotlin/.../LumiAccessibilityService.kt` — bubble, menu, text capture, screenshot
- `android/app/src/main/kotlin/.../MainActivity.kt` — method channel `lumi/native`
- `lib/services/` — gemini, speaker (TTS + highlighting), ocr, library, settings
- `lib/screens/reader_screen.dart` — simplified view, read aloud, ask, save
