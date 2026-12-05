import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { editorialAssignmentSource } from "./article-assignment";
import { improveArticle } from "./editorial-review";
import { reviewItems } from "./qa";
import type { BlogDraft, SourceRecord } from "./types";

const local = path.resolve(process.env.ATLAS_EVERGREEN_FIXTURES ?? "test-results/atlas-evergreen-verification");
const originals = path.resolve(process.env.ATLAS_EVERGREEN_ORIGINAL_RUNS ??
  path.join(process.env.TEMP ?? "", "atlas-bilingual-editorial-worktree", "test-results", "atlas-editorial-on-demand"));
const expected = [
  ["api-ja.md", "b163ba8f-1ef0-4da6-9a03-af8067b8d955", "READY_FOR_REVIEW", 86],
  ["api-en.md", "r-879a054c", "RESEARCH_BLOCKED", 84],
  ["delegation-ja.md", "r-e74866fa", "RESEARCH_BLOCKED", 82],
  ["delegation-en.md", "r-7485fdab", "NEEDS_CHANGES", null],
  ["workspace-ja.md", "27264087-3eda-4731-b186-62d9a0eaf4da", "READY_FOR_REVIEW", 86],
  ["workspace-en.md", "r-e44f04eb", "RESEARCH_BLOCKED", 84],
  ["custom-apps-ja.md", "r-e3417d3e", "RESEARCH_BLOCKED", 86],
  ["custom-apps-en.md", "r-a583dcd0", "NEEDS_CHANGES", null],
] as const;

const read = (file: string) => fs.readFileSync(file, "utf8");
const json = (file: string) => JSON.parse(read(file));
const available = fs.existsSync(path.join(local, "collection-results.json"));

for (const [file, run, status, score] of expected) {
  test(`replay saved evergreen edition ${file}`, {
    skip: !available && !process.env.ATLAS_EVERGREEN_FIXTURES && "Local evergreen archive is unavailable",
  }, async (t) => {
    const archive = json(path.join(local, "collection-results.json"));
    const edition = archive.editions.find((item: { article: string }) => item.article === file);
    assert.equal(edition.status, status);
    assert.equal(edition.score, score);
    const runRoot = path.join(run.startsWith("r-") ? local : originals, run);
    const slug = edition.attempts.at(-1).slug;
    const files = fs.readdirSync(path.join(runRoot, "atlas-memory"), { recursive: true, encoding: "utf8" });
    const reviewFile = files.find((name) => name.endsWith("history.json") && name.split(path.sep).includes(slug));
    assert.ok(reviewFile);
    const reviewDir = path.dirname(path.join(runRoot, "atlas-memory", reviewFile));
    const historical = json(path.join(reviewDir, "history.json")).rounds;
    const round = historical.findLast((item: { review?: unknown }) => item.review) ?? historical.at(-1);
    const roundDir = path.join(reviewDir, `round-${round.round}`);
    const saved = json(path.join(roundDir, "drafts", slug + ".json"));
    const body = read(path.join(roundDir, "drafts", slug + ".md")).trim();
    assert.equal(read(path.join(local, file)).trim(), `# ${saved.title}\n\n${body}`.replace(/\r\n/g, "\n"));
    assert.deepEqual(saved.sourceUrls, edition.cited);
    const now = new Date("2026-12-04T00:00:00Z");
    const primary = editorialAssignmentSource(edition.topic, now);
    const evidence: SourceRecord[] = json(path.join(roundDir, "research", "sources.json")).map(
      ({ url, title, publisher, factExcerpt }: Record<string, string>) => ({
        ...primary, url, canonicalUrl: url, title, publisher, summary: factExcerpt,
        assignment: undefined, supplementFor: primary.canonicalUrl, evidenceRole: "primary",
      }),
    );
    const draft: BlogDraft = {
      ...saved, body, slug, locale: edition.locale, category: "practical-ai", canonicalUrl: primary.canonicalUrl,
      editorialType: "practical-tip", editorialTakeaway: saved.practicalTakeaway,
      relatedBlueprints: saved.relatedBlueprints ?? [], seoTitle: saved.title, seoDescription: saved.summary,
      status: "READY_FOR_REVIEW",
    };
    const verify = (article: BlogDraft) => reviewItems({
      now, sources: [primary, ...evidence], blogs: [article], newsletter: null, blueprints: [],
      knownUrls: [], knownTitles: [], knownSlugs: edition.products,
    })[0];
    assert.deepEqual(verify(draft).reasons, []);
    assert.ok(verify({ ...draft, body: `${body}\n\n${evidence[0].summary}` }).findings?.some(
      (finding) => finding.severity === "CRITICAL" && finding.match?.source === evidence[0].canonicalUrl,
    ));
    if (score === null) {
      assert.ok(edition.qa.includes("source paraphrase"));
      assert.equal(round.review, undefined, "Historical deterministic failure did not receive a score");
      return;
    }
    assert.equal(round.score, score);
    // The old technical and research notes in this collection ask for additional
    // context or tighter wording on conditional examples. Replay the original
    // scores with human annotations, rather than infer severity from old kinds in production.
    const issues = round.review.issues.map((issue: { kind: string; action: string }) => ({
      ...issue, severity: ["research", "technical"].includes(issue.kind) ? "RECOMMENDED" : "EDITORIAL",
    }));
    const root = fs.mkdtempSync(path.join(path.dirname(local), "evergreen-replay-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const result = await improveArticle({
      root, primary, locale: edition.locale, edition: "2026-W49", products: [], research: evidence,
      report: { sources: evidence, queries: [], limitations: [] },
      writer: "codex", settings: { rounds: 1, target: 95 }, verify,
      write: async ({ candidate }) => {
        fs.writeFileSync(path.join(candidate.outputDir, candidate.id + ".md"), body);
        fs.writeFileSync(path.join(candidate.outputDir, candidate.id + ".json"), JSON.stringify(saved));
        return { status: "draft", draft };
      },
      review: async () => ({ ...round.review, issues }),
      researchMore: async () => assert.fail("Optional findings must not trigger research"),
    });
    assert.equal(result.workspace.status, "READY_FOR_REVIEW");
    assert.equal(result.workspace.score, score);
    assert.deepEqual(result.workspace.findings, issues);
    assert.equal(result.calls.additionalResearch, 0);
  });
}
