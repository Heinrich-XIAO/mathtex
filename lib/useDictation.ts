"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { liveTranscriber, type Transcriber } from "./live";
import { applyOps } from "./ops";
import { Recorder } from "./recorder";
import type { DictateResult } from "./types";
import { commitLines, getState } from "./store";
import { readDictation } from "./stream";

export type Phase = "idle" | "recording" | "working";
export type Banner = { id: number; text: string; action?: { label: string; run: () => void } };

/** Takes shorter than this are treated as an accidental tap. */
const MIN_TAKE_MS = 300;

export type Fresh = Record<string, { shownAt: number; model: string }>;

export type Timing = { releaseToRender: number; modelMs: number; firstTokenMs: number; model: string; transcript: string } & Pick<DictateResult, "heard" | "sttMs">;

/** What a take sends: the recognizer's transcript, plus the audio when the Recorder captured it. */
type Heard = { transcript: string; wav: Blob | null };

/** iOS lets only one of the speech recognizer and getUserMedia hold the mic. */
const iosLike = () => typeof navigator !== "undefined" && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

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
  const transcriber = useRef<Transcriber | null>(null);
  const targetRef = useRef(0);
  /** Also listen to the mic for the level meter and the silence check (not on iOS, where the recognizer needs the mic to itself). */
  const useRecorder = useRef(true);

  useEffect(() => {
    recorder.current = new Recorder();
    transcriber.current = liveTranscriber(setLive);
    useRecorder.current = !(transcriber.current.available && iosLike());
    return () => recorder.current?.close();
  }, []);

  useEffect(() => {
    if (phase !== "recording") return setLevel(0);
    let raf = 0;
    const tick = () => {
      setLevel(useRecorder.current ? recorder.current?.level ?? 0 : 0.4);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [phase]);

  const say = useCallback((text: string, action?: Banner["action"]) => setBanner({ id: Date.now(), text, action }), []);

  const send = useCallback(
    (heard: Heard, docId: string, targetLine: number, released: number) => {
      inflight.current++;
      setPhase("working");
      const run = async () => {
        const doc = getState().docs.find((d) => d.id === docId);
        if (!doc) return;
        const sentIds = doc.lines.map((l) => l.id);
        try {
          const meta = JSON.stringify({ transcript: heard.transcript, lines: doc.lines.map((l) => l.latex), target: targetLine, context: doc.context });
          let init: RequestInit = { headers: { "Content-Type": "application/json" }, body: meta };
          if (heard.wav) {
            const form = new FormData();
            form.append("audio", heard.wav, "take.wav");
            form.append("meta", meta);
            init = { body: form };
          }
          const res = await fetch("/api/dictate", { method: "POST", ...init });
          const data = await readDictation(res, (partial) => setLive(partial));
          const current = getState().docs.find((d) => d.id === docId)?.lines ?? [];
          const next = applyOps(current, data.ops, data.transcript, sentIds);
          const same = next.length === current.length && next.every((l, i) => l.id === current[i].id && l.latex === current[i].latex);
          if (data.ignore || data.ops.length === 0 || same) {
            say(data.transcript ? `Heard “${clip(data.transcript)}” — nothing to change, so nothing changed.` : "Only heard noise — nothing changed.");
          } else {
            const before = new Map(current.map((l) => [l.id, l.latex]));
            commitLines(docId, (lines) => applyOps(lines, data.ops, data.transcript, sentIds));
            const after = getState().docs.find((d) => d.id === docId)?.lines ?? [];
            const shownAt = Date.now();
            setFresh(Object.fromEntries(after.filter((l) => before.get(l.id) !== l.latex).map((l) => [l.id, { shownAt, model: data.model }])));
          }
          const timing: Timing = { releaseToRender: Math.round(performance.now() - released), modelMs: data.modelMs, firstTokenMs: data.firstTokenMs, model: data.model, transcript: data.transcript, heard: data.heard, sttMs: data.sttMs };
          const w = window as unknown as { __mathtexTimings?: Timing[] };
          (w.__mathtexTimings ??= []).push(timing);
          console.info("[mathtex] take", JSON.stringify(timing));
        } catch (e) {
          if (e instanceof Error && e.message === "no words") {
            return say(transcriber.current?.available ? "Didn’t catch any words — nothing changed." : "The cloud transcriber is unavailable and this browser has no speech recognizer of its own — nothing changed.");
          }
          console.error("[mathtex] dictate failed", e);
          say("Couldn’t process that take — nothing changed.", { label: "Retry", run: () => send(heard, docId, targetLine, performance.now()) });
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
      startPromise.current = useRecorder.current
        ? recorder.current!.start().catch((e) => {
            recordingRef.current = false;
            transcriber.current?.cancel();
            setPhase(inflight.current ? "working" : "idle");
            say(e?.name === "NotAllowedError" ? "Microphone access is blocked. Allow it in your browser’s site settings." : "Couldn’t open the microphone.");
          })
        : Promise.resolve();
    },
    [say],
  );

  const stop = useCallback(async () => {
    if (!recordingRef.current) return;
    const released = performance.now();
    await startPromise.current;
    if (!recordingRef.current) return;
    recordingRef.current = false;
    const take = useRecorder.current ? recorder.current!.stop() : null;
    const docId = getState().currentId;
    const back = () => setPhase(inflight.current ? "working" : "idle");
    if (useRecorder.current) {
      if (!take || take.durationMs < MIN_TAKE_MS) {
        transcriber.current?.cancel();
        back();
        return say("Too short — hold while you speak. Nothing changed.");
      }
      if (take.voicedRatio < 0.03 || take.peak < 0.02) {
        transcriber.current?.cancel();
        back();
        return say("Didn’t hear anything — nothing changed.");
      }
    }
    setPhase("working");
    const { text: transcript, error } = await transcriber.current!.finish();
    const wav = take?.wav ?? null;
    // With audio, the server's cloud transcriber may still hear words the recognizer missed.
    if (!transcript && !wav) {
      back();
      if (error === "not-allowed" || error === "service-not-allowed") return say("Speech recognition is blocked. Allow the microphone for this site — nothing changed.");
      if (error) return say(`This browser’s speech recognizer isn’t working (${error}). Try Chrome or Safari — nothing changed.`);
      return say("Didn’t catch any words — nothing changed.");
    }
    setLive(transcript);
    send({ transcript, wav }, docId, targetRef.current, released);
  }, [say, send]);

  const cancel = useCallback(() => {
    if (!recordingRef.current) return;
    recordingRef.current = false;
    transcriber.current?.cancel();
    recorder.current?.cancel();
    setPhase(inflight.current ? "working" : "idle");
    say("Cancelled — nothing changed.");
  }, [say]);

  return { phase, live, target, level, banner, setBanner, fresh, setFresh, start, stop, cancel };
}

function clip(s: string, n = 60) {
  return s.length > n ? `${s.slice(0, n)}…` : s;
}
