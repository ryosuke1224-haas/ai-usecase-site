import type { SourceMatch } from "./editorial-findings";
import type { SourceRecord } from "./types";

type Unit = { value: string; start: number; end: number };
const japanese = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const markdownLink = /\[([^\]\n]*)\]\((?:<[^<>\n]*>|(?:[^\s()]|\([^\s()]*\))*)(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'))?\)/g;

function units(text: string, characters: boolean): Unit[] {
  return Array.from(text.matchAll(characters ? /[\p{L}\p{N}]/gu : /[\p{L}\p{N}]+/gu), (match) => ({
    value: match[0].normalize("NFKC").toLowerCase(),
    start: match.index,
    end: match.index + match[0].length,
  }));
}

function longestRun(article: Unit[], evidence: Unit[]) {
  const runs = new Uint32Array(evidence.length + 1);
  let best = { length: 0, articleEnd: 0, sourceEnd: 0 };
  for (const [index, token] of article.entries()) {
    // Walk backwards so each cell still sees the preceding article token's row.
    for (let end = evidence.length; end > 0; end--) {
      runs[end] = token.value === evidence[end - 1].value ? runs[end - 1] + 1 : 0;
      if (runs[end] > best.length) best = { length: runs[end], articleEnd: index, sourceEnd: end - 1 };
    }
  }
  return best;
}

export function sourceSimilarity(body: string, source: Pick<SourceRecord, "canonicalUrl" | "summary">): SourceMatch | undefined {
  const evidence = source.summary.replace(/<[^>]*>/g, " ").trim();
  const prose = body.replace(markdownLink, "$1").replace(/https?:\/\/[^\s<>`"\[\]、。！？「」]+/gi, " ");
  const characters = japanese.test(evidence);
  const threshold = characters ? 40 : 10;
  const sourceUnits = units(evidence, characters);
  if (sourceUnits.length < threshold) return undefined;

  let best: SourceMatch | undefined;
  for (const paragraph of prose.split(/\n\s*\n/)) {
    const articleUnits = units(paragraph, characters);
    const { length, articleEnd, sourceEnd } = longestRun(articleUnits, sourceUnits);
    if (length < threshold || length <= (best?.value ?? 0)) continue;
    const passage = paragraph.slice(articleUnits[articleEnd - length + 1].start, articleUnits[articleEnd].end);
    const sourcePassage = evidence.slice(sourceUnits[sourceEnd - length + 1].start, sourceUnits[sourceEnd].end);
    if (!characters && sourcePassage.length < 50) continue;
    best = {
      source: source.canonicalUrl,
      passage: passage.slice(0, 700),
      sourcePassage: sourcePassage.slice(0, 700),
      metric: characters ? "consecutive characters" : "consecutive words",
      value: length,
      threshold,
      reason: characters
        ? "The draft reproduces at least 40 consecutive source characters after normalizing case and punctuation."
        : "The draft reproduces at least 10 consecutive source words spanning at least 50 characters after normalizing case and punctuation.",
    };
  }
  return best;
}

export function sharedTokenProportion(passage: string, evidence: string): number {
  const segmenter = new Intl.Segmenter("und", { granularity: "word" });
  const words = (text: string) => new Set(Array.from(segmenter.segment(text.normalize("NFKC").toLowerCase()))
    .filter(({ isWordLike }) => isWordLike).map(({ segment }) => segment));
  const actual = words(passage);
  const expected = words(evidence);
  const shared = [...expected].filter((word) => actual.has(word)).length;
  return shared / (new Set([...actual, ...expected]).size || 1);
}
