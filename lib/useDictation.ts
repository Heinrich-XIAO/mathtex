"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { liveTranscriber } from "./live";
import { applyOps } from "./ops";
import { Recorder, type Take } from "./recorder";
import { commitLines, getState } from "./store";
import { readDictation } from "./stream";

export type Phase = "idle" | "recording" | "working";
export type Banner = { id: number; text: string; action?: { label: string; run: () => void } };

/** Takes shorter than this are treated as an accidental tap. */
const MIN_TAKE_MS = 300;

export type Fresh = Record<string, { shownAt: number; model: string }>;

export type Timing = { releaseToRender: number; modelMs: number; firstTokenMs: number; uploadKb: number; durationMs: number; model: string };

export function useDictation() {
  const recorder = useRef<Recorder | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [live, setLive] = useState("");
  const [target, setTarget] = useState(0);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [level, setLevel] = useState(0);
  /** Lines the latest take added or changed, awaiting a quick right/wrong verdict. */
  const [fresh, setFresh] = useState<Fresh>({});
  const queue = useRef<Promise<void>>(Promise.resolve());
  const inflight = useRef(0);
  const recordingRef = useRef(false);
  const startPromise = useRef<Promise<void> | null>(null);
  const transcriber = useRef<ReturnType<typeof liveTranscriber> | null>(null);
  const targetRef = useRef(0);

  useEffect(() => {
    recorder.current = new Recorder();
    transcriber.current = liveTranscriber(setLive);
    return () => recorder.current?.close();
  }, []);

  useEffect(() => {
    if (phase !== "recording") return setLevel(0);
    let raf = 0;
    const tick = () => {
      setLevel(recorder.current?.level ?? 0);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [phase]);

  const say = useCallback((text: string, action?: Banner["action"]) => setBanner({ id: Date.now(), text, action }), []);

  const send = useCallback(
    (take: Take, docId: string, targetLine: number, released: number) => {
      inflight.current++;
      setPhase("working");
      const run = async () => {
        const doc = getState().docs.find((d) => d.id === docId);
        if (!doc) return;
        const sentIds = doc.lines.map((l) => l.id);
        try {
          const res = await fetch("/api/dictate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ audio: take.wavBase64, lines: doc.lines.map((l) => l.latex), target: targetLine, context: doc.context }),
          });
          const data = await readDictation(res, (partial) => setLive(partial));
          if (data.ignore || data.ops.length === 0) {
            say(data.transcript ? `Heard “${clip(data.transcript)}” — nothing to write, so nothing changed.` : "Only heard noise — nothing changed.");
          } else {
            const before = new Map(getState().docs.find((d) => d.id === docId)?.lines.map((l) => [l.id, l.latex]));
            commitLines(docId, (lines) => applyOps(lines, data.ops, data.transcript, sentIds));
            const after = getState().docs.find((d) => d.id === docId)?.lines ?? [];
            const shownAt = Date.now();
            setFresh(Object.fromEntries(after.filter((l) => before.get(l.id) !== l.latex).map((l) => [l.id, { shownAt, model: data.model }])));
          }
          const timing: Timing = { releaseToRender: Math.round(performance.now() - released), modelMs: data.modelMs, firstTokenMs: data.firstTokenMs, model: data.model, uploadKb: Math.round(take.wavBase64.length / 1024), durationMs: Math.round(take.durationMs) };
          const w = window as unknown as { __mathtexTimings?: Timing[] };
          (w.__mathtexTimings ??= []).push(timing);
          console.info("[mathtex] take", timing, data);
        } catch (e) {
          console.error("[mathtex] dictate failed", e);
          say("Couldn’t process that take — nothing changed.", { label: "Retry", run: () => send(take, docId, targetLine, performance.now()) });
        }
      };
      queue.current = queue.current.then(run).finally(() => {
        inflight.current--;
        if (inflight.current === 0 && !recordingRef.current) {
          setPhase("idle");
          setLive("");
        }
      });
    },
    [say],
  );

  const start = useCallback(
    (targetLine = 0) => {
      if (recordingRef.current) return;
      recordingRef.current = true;
      targetRef.current = targetLine;
      setTarget(targetLine);
      setLive("");
      setBanner(null);
      setPhase("recording");
      transcriber.current?.start();
      startPromise.current = recorder.current!.start().catch((e) => {
        recordingRef.current = false;
        transcriber.current?.stop();
        setPhase(inflight.current ? "working" : "idle");
        say(e?.name === "NotAllowedError" ? "Microphone access is blocked. Allow it in your browser’s site settings." : "Couldn’t open the microphone.");
      });
    },
    [say],
  );

  const stop = useCallback(async () => {
    if (!recordingRef.current) return;
    const released = performance.now();
    await startPromise.current;
    if (!recordingRef.current) return;
    recordingRef.current = false;
    transcriber.current?.stop();
    const take = recorder.current!.stop();
    const docId = getState().currentId;
    const back = () => setPhase(inflight.current ? "working" : "idle");
    if (!take || take.durationMs < MIN_TAKE_MS) {
      back();
      return say("Too short — hold while you speak. Nothing changed.");
    }
    if (take.voicedRatio < 0.03 || take.peak < 0.02) {
      back();
      return say("Didn’t hear anything — nothing changed.");
    }
    send(take, docId, targetRef.current, released);
  }, [say, send]);

  const cancel = useCallback(() => {
    if (!recordingRef.current) return;
    recordingRef.current = false;
    transcriber.current?.stop();
    recorder.current?.cancel();
    setPhase(inflight.current ? "working" : "idle");
    say("Cancelled — nothing changed.");
  }, [say]);

  return { phase, live, target, level, banner, setBanner, fresh, setFresh, start, stop, cancel };
}

function clip(s: string, n = 60) {
  return s.length > n ? `${s.slice(0, n)}…` : s;
}
