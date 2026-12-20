# MathTex v2 brief

This is the only description of what to build. An earlier version existed; it is not a reference. Do not read git history, old tags, the old deployment, or anything else from v1. Design and build from this brief.

## What it is

A web app where a student holds a key, says math out loud, and sees it typeset as LaTeX a moment later. The point is speed and low friction: talking should be faster than typing LaTeX or using an equation editor.

The demo that sells it: hold space, say "dy dx equals x squared times x cubed", let go, and within about 1.5 seconds see dy/dx = x²(x³) rendered, with what it heard shown underneath.

## What the owner asked for

These are reconstructed from the v1 work. Treat them as the requirements.

### Dictation
- Push-to-talk: hold spacebar on desktop, or hold a button. No always-on listening.
- **Write exactly what was said.** Never simplify, solve, reorder or "fix" the math. x²(x³) stays x²(x³), not x⁵. Keep slips a human would plausibly make; only flag clear mismatches.
- Speak several steps in one go and get several lines.
- Voice editing: "scratch that" removes the last line; "make it cubed instead of squared" changes the right line. Targeting a specific line by voice (e.g. a small mic on each line) should work.
- Common spoken math must work: powers, fractions ("a over b"), derivatives ("d y d x"), integrals with bounds, sums, roots, Greek letters, primes and dots, "the quantity x plus y" as parentheses, "would mean" / "implies" as ⟹.
- Silence, noise, coughs and blank recordings must do nothing, and when the app discards a take on its own, it says so (a small banner), never silently.
- When the app isn't sure, the line is marked uncertain (amber) instead of being silently wrong. Show the transcript so the student can see what it heard.

### Speed
- Latency is a top priority. Target about 1.5 s from releasing the key to the rendered line, and show progress while it works (ideally the transcript or a provisional equation appearing live while still speaking, then firming up on release).
- The owner explicitly did **not** want leading/trailing silence trimmed off recordings.
- Pick models by measuring them on real spoken-math clips (accuracy and latency), not by reputation.

### Context
- The student can give the app background material (the problem set, notes) per document, so it can predict notation better. A dialog for this; it's fine for it to appear on first load, but it must not be annoying.

### Workspace
- Documents ("files"), each a stack of equation lines. New, rename, delete (delete asks for confirmation in a proper dialog). New documents default to a date-time name, dd/mm/yy hh:mm.
- Undo and redo (Ctrl+Z / Ctrl+Y and on-screen buttons), surviving reload.
- Copy LaTeX per line and for the whole document. Export as image is a nice-to-have.
- Long equations must wrap or shrink sensibly (e.g. never leave "x =" alone on one line with the fraction on the next).
- The list must scroll properly with many lines.

### Accounts and sync
- Sign in with Google. Every user's documents are private to them and sync across devices.
- The API must reject requests that aren't signed in, so strangers can't spend the AI credits.

### Feedback on accuracy
- The owner wanted to measure how accurate dictation is: after a line appears, the student can quickly mark it right or wrong (swipe right/left, Tinder-style), optionally saying why it's wrong. Store these verdicts (with how long the decision took) so accuracy can be tracked over time.

### Look and feel
- Minimal and quiet: no header, status text or clutter. Borderless lines, big rendered math, small grey transcript.
- The talk control is a small pill at the bottom, like a "dynamic island".
- Installable as a PWA on phones, with an Add to Home Screen hint on iOS.

## Constraints
- Hosting: Vercel, project already connected to github.com/Heinrich-XIAO/mathtex; pushing `main` deploys to https://mathtex.vercel.app. `OPENROUTER_API_KEY` is set as a Vercel environment variable.
- AI goes through OpenRouter (the owner wants to be able to swap and benchmark models). API keys stay on the server, never in the browser bundle or in commits.
- The stack beyond that (framework, database, auth provider, models) is your choice; justify it briefly in the README.
- Prove things work on the real deployed app, including a real voice round trip, before calling a milestone done.

## Suggested order
1. Core loop: hold, speak, see one rendered line, deployed.
2. Speed: measure and get under ~1.5 s with live feedback.
3. Multi-line, voice edits, undo/redo, uncertainty and silence handling.
4. Google sign-in, per-user synced documents, protected API.
5. Context per document, verdict swiping, PWA, polish.
