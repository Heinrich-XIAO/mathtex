export type Line = {
  id: string;
  latex: string;
  /** What the model heard for the take that produced or last changed this line. */
  transcript: string;
  uncertain: boolean;
  /** Short reason when uncertain. */
  note: string;
  createdAt: number;
  /** Set once the student swiped a verdict on this line. */
  verdict?: "right" | "wrong";
};

export type Doc = {
  id: string;
  name: string;
  lines: Line[];
  /** Background material (problem set, notes) used to predict notation. */
  context: string;
  createdAt: number;
  updatedAt: number;
};

/** Line numbers are 1-based and refer to the document as sent, before any op is applied. */
export type Op =
  | { op: "add"; latex: string; uncertain: boolean; note: string }
  | { op: "replace"; line: number; latex: string; uncertain: boolean; note: string }
  | { op: "delete"; line: number };

/** Cloud speech-to-text providers, tried in order on their free tiers. */
export type SttSource = "hackclub" | "groq" | "cloudflare";

export type DictateResult = {
  transcript: string;
  /** True when the take held no usable speech (silence, noise, cough). */
  ignore: boolean;
  ops: Op[];
  model: string;
  /** Server-measured time spent waiting on the model. */
  modelMs: number;
  /** Who produced the transcript Claude saw. */
  heard: SttSource | "browser";
  /** Server-measured cloud transcription time; 0 when the browser's transcript was used. */
  sttMs: number;
};

export type DictateRequest = {
  /** What the browser's speech recognizer heard; may be empty when audio is sent too. */
  transcript: string;
  lines: string[];
  /** 1-based line the student aimed the take at, or 0. */
  target: number;
  context: string;
};
