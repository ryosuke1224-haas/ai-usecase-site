import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import type { ArticleLanguageMode, ArticleLocale } from "../../src/lib/blog/locale";
import { leaksEditorialCalibration, sensitiveEditorialText } from "./editorial-safety";
import { approvedEditorialUrl } from "./live-research";
import type { SourceRecord } from "./types";

export type StartingDraft = { title: string; summary: string; body: string };
export type ArticleAssignment = { topic: string; urls?: string[]; drafts?: Partial<Record<ArticleLocale, StartingDraft>> };

export function readEditorialInput(file: string): string {
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.size > 100_000) throw new Error("Select a regular text file smaller than 100 KB.");
  return readFileSync(file, "utf8").replace(/^\uFEFF/, "");
}

export function assignmentTopic(value: string): string {
  const topic = value.trim();
  if (topic.length < 6 || topic.length > 180 || /[\r\n]/.test(topic) ||
      sensitiveEditorialText(topic) || leaksEditorialCalibration(topic)) throw new Error("The topic is invalid or private.");
  return topic;
}

export function publicArticleUrls(values: readonly string[]): string[] {
  if (values.length < 1 || values.length > 3 || values.some((url) => !approvedEditorialUrl(url))) {
    throw new Error("Provide one to three HTTPS article URLs from publishers supported by the verifier.");
  }
  return [...new Set(values)];
}

export function markdownStartingDraft(value: string): StartingDraft {
  if (value.length > 40_000 || sensitiveEditorialText(value) || leaksEditorialCalibration(value)) {
    throw new Error("The Markdown was quarantined. No copy was saved or sent to a writer.");
  }
  const match = /^# ([^\r\n]+)\r?\n+([\s\S]+)$/.exec(value.trim());
  if (!match?.[2].trim()) throw new Error("Start the Markdown with a level-one title followed by the body.");
  const [, title, body] = match;
  return { title: assignmentTopic(title), summary: body.trim().split(/\r?\n\r?\n/)[0].slice(0, 160), body: body.trim() };
}

export function topicList(value: string): ArticleAssignment[] {
  const topics = [...new Set(value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean))];
  if (!topics.length || topics.length > 20) throw new Error("Use one to twenty topics, one per line.");
  return topics.map((topic) => ({ topic: assignmentTopic(topic) }));
}

export function editorialAssignmentSource(topic: string, now: Date): SourceRecord {
  const url = "atlas-topic:" + createHash("sha256").update(assignmentTopic(topic).normalize("NFKC").toLowerCase()).digest("hex").slice(0, 24);
  return {
    url, canonicalUrl: url, title: topic, publisher: "Atlas assignment", assignment: true, evergreen: true,
    editorialType: "practical-tip", publishedAt: null, retrievedAt: now.toISOString(), relevance: 60,
    summary: "Editorial assignment only. Independently verified public sources must substantiate factual claims.",
    implication: "Help a business reader decide how to get started and where human oversight belongs.",
    editorialPlan: {
      question: topic, readerValue: "Understand the mechanism and identify a practical first step.",
      queries: [topic, topic.slice(0, 175) + " official documentation"],
    },
  };
}

export function plannedEditorialLaunches(count: number, language: ArticleLanguageMode): number {
  return count * (language === "both" ? 5 : 3);
}
