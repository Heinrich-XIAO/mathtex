# MathTex v2

Hold space (or the pill at the bottom), say math, let go, and see it typeset. Built from `BRIEF.md` only.

Live: https://mathtex.vercel.app (pushing `main` deploys).

## Stack and why

- **Next.js 16 (App Router) on Vercel.** The project already deploys from this repo; one framework covers the page and the server route that holds the OpenRouter key.
- **KaTeX** for rendering: fast, synchronous, and it covers the LaTeX subset that spoken math needs.
- **One-step audio → LaTeX through OpenRouter.** The browser records PCM through an AudioWorklet and sends a 16 kHz mono WAV (about 32 KB per second) to `/api/dictate`. The server sends the audio, the document's current lines, and the document's background material to an audio-capable model, which returns JSON: a transcript, an `ignore` flag, and ops (`add` / `replace` / `delete`). One call does transcription, LaTeX, voice edits and uncertainty, which is faster than separate speech-to-text and LaTeX calls.
- **Streaming.** `/api/dictate` streams the model's tokens as NDJSON, so the transcript appears in the pill while the model is still writing. While the key is held, the browser's own speech recognizer (where it exists, not on iOS) shows a provisional transcript.
- **Model:** the default is `google/gemini-3.5-flash-lite`, a placeholder until the benchmark runs (see Status). Override with the `MODEL` env var. `bench/` measures accuracy and latency on spoken-math clips through the deployed route.
- **Convex for sync, no sign-in yet** (the owner's call). Each browser makes an unguessable workspace id (a random UUID plus 8 more hex characters) on its first visit. Documents (`v2_docs`) and verdicts (`v2_verdicts`) are stored under that id. The drawer's **Copy link for another device** gives a `?w=<id>` link; opening it on another device joins the same workspace, and any documents already on that device join it too. Anyone who has the link can read and edit those documents. Google sign-in replaces this later.
- **Convex deployment:** Convex refused to create a new project because the team is at its deployment limit. v2 therefore uses the project that the Vercel project's existing `CONVEX_DEPLOY_KEY` points to. The tables carry a `v2_` prefix so they can't collide with old data. Production builds run `scripts/vercel-build.sh`, which deploys the Convex functions and then builds Next.js with `NEXT_PUBLIC_CONVEX_URL` set.

## Decisions the brief left open

- **"times"** is written as juxtaposition. The right factor gets parentheses when juxtaposition would merge it with the left factor (`x^{2}(x^{3})`, `2(3)`). `\cdot` is used only when the student says "dot", and `\times` only for "cross" or "times sign".
- **New lines** start at "next line", "new line", "next step", "then", or a clear pause between complete statements. "implies" and "would mean" stay on the same line as ⟹.
- **Per-line mic:** hold the small mic on a line. Edit instructions ("make it cubed") change that line. Plain dictation replaces that line.
- **Discards.** A take shorter than 0.3 s, or one with almost no voice energy, is discarded in the browser. The model can also mark a take as `ignore` (noise, cough). Every discard shows a banner that ends "nothing changed". A failed request shows a banner with **Retry**, which resends the same audio.
- **No trimming.** The whole take is sent, including leading and trailing silence, as the brief asks.
- **Serial takes.** If a new take is released while one is still processing, it waits, so its line numbers refer to the document after the earlier take landed.
- **Mic warm-up.** The microphone stays open for 20 s after a take, so the next press records instantly. Then it is released. Nothing is recorded or sent unless the key is held.
- **Copy all** produces one `\[ … \]` per line, separated by blank lines. This pastes into LaTeX, MathJax and KaTeX Markdown.
- **Undo/redo** covers line changes per document, keeps 100 steps, and is stored in localStorage, so it survives a reload.
- **Verdicts.** Lines that a take added or changed get ✓/✗ buttons. On touch you swipe right or left, and on a keyboard you press → or ←. ✗ opens an optional "what was wrong?" field. Each verdict stores the LaTeX, the transcript, the model, the reason, and `decisionMs` (from the line appearing to the decision). Verdicts queue in localStorage until server storage exists.
- **Context dialog** is offered once, on the very first visit, and has a Skip button. After that it opens only from the book icon (top right). The icon is darker when the document has background material. The dialog accepts pasted text or a .txt, .md or .tex file, up to 12,000 characters.
- **Long equations:** a line is shown at full size if it fits. If it fits at 72% size or more, it is shrunk. Otherwise it wraps at top-level relations (`=`, `\le`, `\implies` and others). The left-hand side always stays with its first relation, so "x =" is never alone on a row. Any chunk that is still too wide shrinks, down to 50%.
- **Interim API guard:** with no sign-in (the owner's call for now), `/api/dictate` accepts only same-origin browser calls, plus benchmark calls that carry the secret `BENCH_TOKEN` header. This is not real protection: someone determined can still spend credits.
- **How sync works.** The browser keeps the working copy in localStorage, so the app also works offline. Each change is sent to Convex about 400 ms later. A live query brings back other devices' changes. Conflicts are resolved per document by `updatedAt`: the later write wins, and the server ignores writes older than what it has. A device whose clock runs behind can therefore lose a simultaneous edit. A deleted document is kept on the server as a tombstone, so the delete reaches every device. Undo history stays on each device. The untouched blank document a new device starts with is never uploaded.

## Status

| Milestone | State |
|---|---|
| 1. Core loop | Built and deployed. The UI round trip is verified on production with a real audio file played as the microphone. **Blocked:** the `OPENROUTER_API_KEY` on Vercel is rejected by OpenRouter (401 "User not found", which is also what a made-up key returns). No line can render from speech until the key is replaced. |
| 2. Speed | Streaming and the benchmark harness are built. **Blocked** on the same key: no measurements yet, so no model is chosen. |
| 3. Multi-line, edits, undo/redo, uncertainty, silence | Built. Undo/redo, the amber uncertain style and silence discards are verified on production. Multi-line output and voice edits depend on the model (blocked). |
| 4. Sync (sign-in deferred by the owner) | Done and verified on production with two browsers sharing a workspace (`e2e/sync.mjs`): content, live edits, new documents, and deletes all propagate; reloads keep the result. Verdicts reach Convex (`verdicts:stats` reports accuracy per model). Sign-in and a properly protected API wait until the owner asks for them. |
| 5. Context, verdicts, PWA, polish | Context dialog, verdict UI, export as image, manifest, icons, service worker and iOS install hint are built. The UI is verified on production. Verdicts are stored in Convex. |

## Develop

```sh
npm install
npx convex dev         # local Convex backend (CONVEX_AGENT_MODE=anonymous works without an account)
npm run dev            # http://localhost:3000 (the model needs OPENROUTER_API_KEY in .env.local)
npm test               # unit tests (ops, equation splitting)
node e2e/ui.mjs <url>  # documents, dialogs, undo/redo across reload, long-equation fit, PWA
node e2e/sync.mjs <url> # two browsers, one workspace: edits and deletes propagate
node e2e/voice.mjs bench/clips/demo__Samantha.wav [url]   # real voice round trip through the UI
```

### Benchmark

```sh
bench/make-clips.sh                          # 4 macOS voices × 30 spoken cases + 3 noise clips (16 kHz WAV)
node bench/run.mjs google/gemini-3.5-flash-lite google/gemini-3.8-flash ...
```

`bench/cases.json` holds each case's spoken text and the expected final document. It covers single lines, multi-line takes, voice edits, per-line targets, and silence or noise. The runner posts each clip to the deployed `/api/dictate`, using the `x-bench-token` header (the token is read from `~/.config/mathtex/bench_token` and set as Vercel `BENCH_TOKEN`) and an `x-model` override. It scores the result against the expected LaTeX after normalisation and reports p50 and p90 model latency. The clips are synthetic voices, a proxy for real student recordings. Each run's summary is written to `bench/results/`.

## Secrets

`OPENROUTER_API_KEY` and `BENCH_TOKEN` are Vercel environment variables, read only on the server. Neither appears in the repo or the browser bundle.
