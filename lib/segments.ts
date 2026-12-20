const RELATIONS = [
  "\\Longleftrightarrow", "\\Longrightarrow", "\\Leftrightarrow", "\\Rightarrow", "\\implies", "\\impliedby", "\\iff",
  "\\approx", "\\equiv", "\\propto", "\\simeq", "\\cong", "\\neq", "\\leq", "\\geq", "\\ne", "\\le", "\\ge", "\\sim",
  "\\to", "\\mapsto", "\\in", "\\subseteq", "\\subset",
  "=", "<", ">",
];

/**
 * Split LaTeX into chunks at top-level relation symbols ("=", "\le", "\implies"...),
 * keeping each relation at the start of the chunk that follows it. The left-hand
 * side is glued to the first relation chunk so a wrap never strands "x =" alone.
 */
export function splitAtRelations(latex: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  let i = 0;
  while (i < latex.length) {
    const c = latex[i];
    if (c === "\\") {
      const m = /^\\([a-zA-Z]+|.)/.exec(latex.slice(i));
      const word = m ? m[0] : "\\";
      if (word === "\\left" || word === "\\begin") depth++;
      else if (word === "\\right" || word === "\\end") depth--;
      else if (depth === 0 && i > start && RELATIONS.includes(word) && !/^[a-zA-Z]/.test(latex.slice(i + word.length, i + word.length + 1))) {
        parts.push(latex.slice(start, i));
        start = i;
      }
      i += word.length;
      continue;
    }
    if (c === "{" || c === "(" || c === "[") depth++;
    else if (c === "}" || c === ")" || c === "]") depth--;
    else if (depth === 0 && i > start && (c === "=" || c === "<" || c === ">")) {
      // Keep "<=" style pairs and repeated "==" together.
      const prev = latex[i - 1];
      if (!(prev === "<" || prev === ">" || prev === "=" || prev === "!")) {
        parts.push(latex.slice(start, i));
        start = i;
      }
    }
    i++;
  }
  parts.push(latex.slice(start));
  const chunks = parts.map((p) => p.trim()).filter(Boolean);
  if (chunks.length >= 2 && !startsWithRelation(chunks[0])) {
    chunks.splice(0, 2, `${chunks[0]} ${chunks[1]}`);
  }
  return chunks;
}

export function startsWithRelation(chunk: string): boolean {
  return RELATIONS.some((r) => chunk.startsWith(r) && !(r.startsWith("\\") && /^[a-zA-Z]/.test(chunk.charAt(r.length))));
}
