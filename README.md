# MathTex v2

Hold space (or the pill at the bottom), say math, let go, and see it typeset. Built from `BRIEF.md` only.

Live: https://mathtex.vercel.app (pushing `main` deploys).

## Stack and why

- **Next.js 16 (App Router) on Vercel.** The project already deploys from this repo. One framework covers the page and the server route that holds the API key.
- **KaTeX** for rendering: fast, synchronous, and it covers the LaTeX subset that spoken math needs.
- **Speech: Voxtral Small through Hack Club AI, then Whisper large v3 turbo on free cloud tiers, with the browser's recognizer as the fallback.** While the key is held, the browser's own speech recognizer (the Web Speech API, in Chrome, Edge and Safari) streams a live transcript into the pill, and the recorder keeps the audio. On release, the browser posts the take to `/api/dictate` as multipart: a 16 kHz mono WAV (`audio`) and the document state (`meta`). It does not wait for the recognizer's final words. If the cloud hears no words, it sends the recognizer's transcript in a second request. The server tries Voxtral Small on Hack Club AI, then Whisper large v3 turbo on Groq, then Whisper on Cloudflare Workers AI, each with a 5 s timeout, and gives Claude the first non-empty transcript. Voxtral answers NONE when it hears no speech. It is occasionally wrong about that, so NONE counts as empty and the next provider checks. If no provider is configured, a provider fails, or a free quota is spent, the server uses the recognizer's transcript instead. Takes over 120 s send no audio and use the recognizer's transcript, which keeps the request under Vercel's 4.5 MB body limit. The route still accepts the old JSON body (bench, iOS). On iOS the recognizer needs the microphone to itself, so iOS sends the recognizer's transcript only. Firefox has no recognizer: it records and sends audio only, and if no cloud provider hears words, a banner says so. The `done` event reports `heard` (`hackclub`, `groq`, `cloudflare` or `browser`) and `sttMs`. Note that Chrome's recognizer sends audio to Google's servers.
- **Free tiers, as of 2026-12 (they change).** Hack Club AI allows $3 of use a day per account. A short Voxtral take costs about $0.0002, so that is over 10,000 takes. Its [rules](https://docs.ai.hackclub.com/guide/rules) limit it to people 18 and under and forbid proxies and resale. Its [server](https://github.com/hackclub/ai) stores each full request, so the recording of every take is kept in Hack Club's logs. In a local test it took about 0.75 s per take, against about 0.3 s for Groq. Cloudflare Workers AI gives 10,000 neurons a day free, and whisper-large-v3-turbo costs 46.63 neurons per audio minute, which is about 214 minutes a day. Groq's response headers for this project's key show 100 requests a day and 1,800 audio seconds an hour. Neither provider bills on the free plan: over the limit they answer 429 (Hack Club AI answers 402), and the route falls back. On production, Whisper on Groq took 0.2–0.35 s per take over eight synthetic-voice clips. No prompt is sent to Whisper: with example sentences as a prompt, it recited one of them for coughs, hums and silence.
- **LaTeX: Claude Opus 5.5 in fast mode through the Anthropic API** (owner's choice: Claude only, no OpenRouter). The server sends the transcript, the document's current lines, and its background material. Claude returns JSON through structured outputs: a transcript, an `ignore` flag, and ops (`add` / `replace` / `delete`). One call covers LaTeX, multi-line takes, voice edits and uncertainty. The tokens stream back as NDJSON. Opus 5.5 can't turn thinking off, so the request uses `effort: low`. It also carries server-side refusal fallbacks (`fallbacks: "default"`). The system prompt is marked for prompt caching, but at about 2k tokens it may be under the model's minimum cacheable length, in which case it is not cached.
- **Why this model, measured.** `node bench/run.mjs` sends 34 recognizer-style transcripts to the deployed route and scores the results against the expected LaTeX. The cases cover powers, fractions, derivatives, integrals, sums, roots, Greek letters, primes and dots, "the quantity", "would mean", multi-line takes, "scratch that", "make it cubed", per-line targets, misheard words ("why equals ex squared") and non-math chatter.

  | Model | Correct | p50 model time | p90 model time |
  |---|---|---|---|
  | **claude-opus-5-5, fast mode** | **34/34** (twice) | **0.83–0.90 s** | 1.0–1.4 s |
  | claude-opus-5-5 | 34/34 | 1.63 s | 2.30 s |
  | claude-sonnet-5-5 | 33/34 | 1.30 s | 2.15 s |

  On the live page, release to rendered line measured 1.2–1.6 s. That figure includes a simulated 300 ms for the recognizer to finish (see Verification). Fast mode costs twice the standard Opus price ($8 / $40 per million input / output tokens). One take is about 2–3k input tokens and about 100 output tokens. Set `CLAUDE_MODEL` (for example `claude-opus-5-5` or `claude-sonnet-5-5`) on Vercel to switch models without a deploy.
- **Convex for sync, no sign-in yet** (owner's call). Each browser makes an unguessable workspace id on its first visit (a random UUID plus 8 more hex characters). Documents (`v2_docs`) and verdicts (`v2_verdicts`) are stored under that id. The drawer's **Copy link for another device** gives a `?w=<id>` link; opening it on another device joins the same workspace, and documents already on that device join it too. Anyone with the link can read and edit the workspace. Google sign-in replaces this later.
- **Convex deployment:** Convex refused to create a new project because the team is at its deployment limit. v2 therefore uses the project that the Vercel project's existing `CONVEX_DEPLOY_KEY` points to, with tables prefixed `v2_`. Production builds run `scripts/vercel-build.sh`, which deploys the Convex functions and then builds Next.js with `NEXT_PUBLIC_CONVEX_URL` set.

## Decisions the brief left open

- **"times"** is written as juxtaposition. The right factor gets parentheses when juxtaposition would merge it with the left factor (`x^{2}(x^{3})`, `2(3)`). `\cdot` is used only when the student says "dot", and `\times` only for "cross" or "times sign".
- **New lines** start at "next line", "new line", "next step", "then", or a clear pause between complete statements. "implies" and "would mean" stay on the same line as ⟹.
- **Per-line mic:** hold the small mic on a line. Edit instructions ("make it cubed") change that line. Plain dictation replaces that line.
- **Discards.** A take is discarded in the browser if it is shorter than 0.3 s or has almost no voice energy. When the take carries audio, the server decides whether it holds words: if neither the cloud transcriber nor the recognizer heard any, it answers "no words". Without audio (iOS), the browser discards a take the recognizer heard no words in. The model can also mark a take as `ignore` (filler words, unrelated talk). Changes that would leave the document as it was are discarded too. Every discard shows a banner that ends "nothing changed". A failed request shows a banner with **Retry**, which resends the same take (audio and transcript). A recognizer error is named in the banner.
- **Early transcription.** When the speaker pauses for 0.3 s while still holding the key, the audio so far goes to `/api/transcribe`. If nothing more is said before release, that transcript is used, so its wait overlaps the hold. Otherwise the whole take is transcribed on release as usual. Early sending stops 30 s into a take. A take that is cancelled may therefore already have been sent for transcription.
- **No trimming.** Nothing is cut from a take: the recognizer listens and the recorder records for the whole time the key is held. When Chrome ends a recognizer session during a pause, MathTex restarts it and keeps the earlier words.
- **Serial takes.** If a new take is released while one is still processing, it waits, so its line numbers refer to the document after the earlier take landed.
- **Mic warm-up.** The recorder's microphone stays open for 20 s after a take, so the next press starts instantly. Then it is released. Nothing is recorded or sent unless the key is held. On iOS the recorder and its meter are off, because only one of the recorder and the recognizer can use the microphone there.
- **Copy all** produces one `\[ … \]` per line, separated by blank lines. This pastes into LaTeX, MathJax and KaTeX Markdown.
- **Undo/redo** covers line changes per document, keeps 100 steps, and is stored in localStorage, so it survives a reload.
- **Verdicts.** Lines that a take added or changed get ✓/✗ buttons. On touch you swipe right or left, and on a keyboard you press → or ←. ✗ opens an optional "what was wrong?" field. Each verdict stores the LaTeX, the transcript, the model, the reason, and `decisionMs` (from the line appearing to the decision). Verdicts queue in localStorage and are uploaded to Convex.
- **Context dialog** is offered once, on the very first visit, and has a Skip button. After that it opens only from the book icon (top right). The icon is darker when the document has background material. The dialog accepts pasted text or a .txt, .md or .tex file, up to 12,000 characters.
- **Long equations:** a line is shown at full size if it fits. If it fits at 72% size or more, it is shrunk. Otherwise it wraps at top-level relations (`=`, `\le`, `\implies` and others). The left-hand side always stays with its first relation, so "x =" is never alone on a row. Any chunk that is still too wide shrinks, down to 50%.
- **Interim API guard:** with no sign-in (the owner's call for now), `/api/dictate` accepts only same-origin browser calls, plus benchmark calls that carry the secret `BENCH_TOKEN` header. This is not real protection: someone determined can still spend credits.
- **How sync works.** The browser keeps the working copy in localStorage, so the app also works offline. Each change is sent to Convex about 400 ms later. A live query brings back other devices' changes. Conflicts are resolved per document by `updatedAt`: the later write wins, and the server ignores writes older than what it has. A device whose clock runs behind can therefore lose a simultaneous edit. A deleted document is kept on the server as a tombstone, so the delete reaches every device. Undo history stays on each device. The untouched blank document a new device starts with is never uploaded.

## Status

| Milestone | State |
|---|---|
| 1. Core loop | Done. Verified on production: the live page, the real server and Claude render dy/dx = x²(x³) from the demo sentence. |
| 2. Speed | Done. The model is picked by measurement (table above). Release to render is 1.2–1.6 s on production, with a live transcript while speaking and the model's output streamed. |
| 3. Multi-line, edits, undo/redo, uncertainty, silence | Done. Verified on production: three steps in one take give three lines; "scratch that" removes the last line; "make it cubed instead of squared" changes only the right line; undo/redo survives reload; silence and noise are discarded with a banner. |
| 4. Sync (sign-in deferred by the owner) | Done and verified on production with two browsers sharing a workspace (`e2e/sync.mjs`). Verdicts reach Convex. |
| 5. Context, verdicts, PWA, polish | Done. Context dialog, verdict swiping, export as image, manifest, icons, service worker and the iOS install hint, verified with `e2e/ui.mjs` on production. |

### Verification, and its one gap

Chrome's speech service refuses sessions from automated Chrome: it answers with `error:network`. So the automated voice test (`e2e/voice.mjs --say "…"`) cannot use the real recognizer. Instead it puts a stand-in recognizer into the real deployed page. The stand-in streams the words while space is held and gives the final transcript 300 ms after release. Everything else is real: a real WAV file played as Chromium's microphone, the mic level and silence check, the recorded audio and its cloud transcription, the API route, Claude, the rendering, and the document state. With `--no-say` the stand-in hears nothing, so a rendered line proves that the cloud transcriber alone heard the clip. The script prints the take's `heard` and `sttMs`. The cloud path has not yet run against real provider keys. The browser recognizer itself still needs one check by a person: hold space in Chrome or Safari and speak. Each take logs its timings to the browser console as `[mathtex] take`.

## Develop

```sh
npm install
npx convex dev         # local Convex backend (CONVEX_AGENT_MODE=anonymous works without an account)
npm run dev            # http://localhost:3000 (the model needs ANTHROPIC_API_KEY in .env.local)
npm test               # unit tests (ops, equation splitting, WAV encoding, transcriber fallback)
node e2e/ui.mjs <url>  # documents, dialogs, undo/redo across reload, long-equation fit, PWA
node e2e/sync.mjs <url> # two browsers, one workspace: edits and deletes propagate
node e2e/voice.mjs bench/clips/demo__Samantha.wav --say "dy dx equals x squared times x cubed" [url]
node e2e/voice.mjs bench/clips/demo__Samantha.wav --no-say [url]   # cloud transcriber only
```

### Benchmark

```sh
node bench/run.mjs claude-opus-5-5:fast claude-opus-5-5 claude-sonnet-5-5
bench/make-clips.sh    # WAV clips (macOS voices plus noise) used as the fake microphone in e2e/voice.mjs
```

`bench/cases.json` holds each case's spoken text and the expected final document. The runner posts recognizer-style transcripts to the deployed `/api/dictate`, with the `x-bench-token` header and an `x-model` override. The token is read from `~/.config/mathtex/bench_token` and also set as Vercel `BENCH_TOKEN`. The runner scores each result against the expected LaTeX after normalisation and reports p50 and p90 model latency. Summaries are written to `bench/results/`.

## Secrets

`ANTHROPIC_API_KEY` and `BENCH_TOKEN` are Vercel environment variables, read only on the server. Neither appears in the repo or the browser bundle.

Cloud transcription uses these optional server variables. With none set, the app behaves exactly as before and uses the browser's recognizer.

- `HACKCLUB_AI_KEY`: a Hack Club AI key.
- `GROQ_API_KEY`: a Groq API key on the free plan.
- `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`: a Cloudflare account and an API token with Workers AI permission.
- `STT_PROVIDERS`: the order to try providers, as a comma list. The default is `hackclub,groq,cloudflare`. Leave a provider out to skip it. The old `OPENROUTER_API_KEY` is still set on Vercel but nothing reads it.
