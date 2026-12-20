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

export type DictateResult = {
  transcript: string;
  /** True when the take held no usable speech (silence, noise, cough). */
  ignore: boolean;
  ops: Op[];
  model: string;
  /** Server-measured time spent waiting on the model. */
  modelMs: number;
};

export type DictateRequest = {
  /** What the browser's speech recognizer heard. */
  transcript: string;
  lines: string[];
  /** 1-based line the student aimed the take at, or 0. */
  target: number;
  context: string;
};
