import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EditorialWorkspace } from "../../components/admin/editorial-workspace";
import { safeEditorialWorkspace } from "../../src/lib/admin/editorial-workspace";
import { publishDecision } from "../../src/lib/admin/editorial";
import { researchTopic } from "./live-research";
import { advance, createRun, queuePlan } from "./pipeline";
import { quantitativeFailures } from "./quantitative-validation";
import { rememberRun } from "./remote";
import type { SourceRecord } from "./types";

const now = new Date("2026-12-03T23:00:00Z");
const seed = "https://blog.google/innovation-and-ai/technology/developers-tools/gemini-api-mid-conversation-updates";
const official = "https://aistudio.google.com/docs/mid-conversation-instructions";
const legacy = "https://ai.google.dev/gemini-api/docs/mid-conversation-instructions";
const excerpt = "An interaction can receive a changed instruction during a conversation without recreating the earlier interaction.";
const primary: SourceRecord = {
  url: seed, canonicalUrl: seed, title: "Introducing mid-conversation instructions in the Gemini API",
  summary: "The release describes updating instructions and tools during an ongoing text interaction.",
  publisher: "Google", retrievedAt: now.toISOString(), publishedAt: now.toISOString(),
  relevance: 80, implication: "Update the handoff instructions.",
  editorialPlan: { question: "How can teams update a handoff?", readerValue: "See when an update helps.",
    alternativeAngle: "Explain the boundary between revising instructions and changing the task.", queries: ["Gemini Interactions instructions"] },
};

test("Databricks-style hypothetical inputs and discount arithmetic pass only within explicit rows", () => {
  const original = "例えば、単価1万円の商品に5%の値引きを適用すると、単価は9,500円です。";
  assert.deepEqual(quantitativeFailures("", original, []), ["unsupported quantitative claim"]);
  const explicit = [
    "## 架空の試算",
    "- 仮定（架空）: 単価 = 10000円",
    "- 仮定（架空）: 値引き率 = 5%",
    "- 試算: 10000円 × 5% = 500円",
    "- 試算: 10000円 − 500円 = 9,500円",
  ].join("\n");
  assert.deepEqual(quantitativeFailures("", explicit, []), []);
  assert.ok(quantitativeFailures("", explicit.replace("9,500円", "9,600円"), []).includes("invalid hypothetical assumption or calculation"));
  assert.ok(quantitativeFailures("", explicit.replace("500円\n- 試算", "500\n- 試算"), []).includes("invalid hypothetical assumption or calculation"));
  assert.ok(quantitativeFailures("", explicit + "\n公式の値引き率は5%です。", []).includes("unsupported quantitative claim"));
  assert.ok(quantitativeFailures("", explicit.replace("値引き率 =", "公式値引き率 ="), []).includes("invalid hypothetical assumption or calculation"));
  assert.deepEqual(quantitativeFailures("公表された値引き率は5%です。", explicit, ["5%"]), []);
});

test("Gemini offline verification follows only approved same-publisher documentation redirects", async () => {
  const seen: string[] = [];
  const report = await researchTopic({ primary, writer: "codex", cwd: ".", search: async () => [
    { url: legacy, excerpt, relevance: "Shows how a handoff can change." },
    { url: "https://ai.google.dev/gemini-api/docs/blocked", excerpt, relevance: "Purported support." },
    { url: "https://aistudio.google.com/docs/unmatched", excerpt, relevance: "Purported support." },
  ], fetchPage: async (input, init) => {
    const url = String(input);
    assert.equal(init?.credentials, "omit");
    assert.equal(init?.redirect, "manual");
    seen.push(url);
    if (url === legacy) return new Response(null, { status: 301, headers: { location: official } });
    if (url.endsWith("/blocked")) return new Response(null, { status: 302, headers: { location: "https://outside.test/private" } });
    if (url === official) return new Response(`# Documentation\n\n${excerpt}`, { headers: { "Content-Type": "text/markdown" } });
    return new Response("<title>Documentation</title><p>Different text.</p>", {
      headers: { "Content-Type": "text/html" },
    });
  } });
  assert.deepEqual(report.sources.map(({ canonicalUrl }) => canonicalUrl), [official]);
  assert.deepEqual(report.limitations, [
    "Supporting candidate 2: Redirect outside approved publisher.",
    "Supporting candidate 3: verbatim passage did not match fetched page.",
  ]);
  assert.equal(seen.some((url) => url.includes("outside.test")), false);
});

test("saved Gemini no-evidence result reconsiders once and stays visible without entering the queue", async (t) => {
  fs.mkdirSync("test-results", { recursive: true });
  const root = fs.mkdtempSync(path.resolve("test-results/editorial-remediation-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const state = { ...createRun(now, "offline-fixture"), stage: "RESEARCH_PACKAGE" as const, selected: [primary], research: [primary] };
  const angles: string[] = [];
  const deps = { root, now, products: [], knownUrls: [], knownTitles: [], dryRun: true,
    enrichTopic: async (source: SourceRecord) => {
      angles.push(source.editorialPlan!.question);
      return { queries: source.editorialPlan!.queries, sources: [],
        limitations: ["No additional source passed page and relevance verification."] };
    } };
  const packaged = await advance(state, deps);
  const drafted = await advance(packaged, deps);
  assert.deepEqual(angles, [primary.editorialPlan?.question, primary.editorialPlan?.alternativeAngle]);
  assert.equal(drafted.blogs.length, 0);
  const item = drafted.editorialWorkspace?.[0];
  assert.equal(item?.status, "RESEARCH_BLOCKED");
  assert.ok(item?.research?.some((reason) => reason.includes("alternative editorial angle")));
  assert.deepEqual(queuePlan(drafted, true), []);
});

test("safe blocked drafts retain editorial details in read-only workspace and private content is dropped", () => {
  const visible = { slug: "databricks-fixture", title: "Reusable metrics", draft: "A safe draft for editors.",
    status: "NEEDS_CHANGES", score: 81, feedback: ["The workflow is clear."], qa: ["Material evidence missing."],
    research: ["Page fetch timed out."], revisions: ["Narrow the product claim."],
    findings: [
      { severity: "RECOMMENDED", kind: "technical", action: "Show a sample configuration if it helps." },
      { severity: "EDITORIAL", kind: "structure", action: "Lead with what the reader can accomplish." },
    ],
    opportunity: { problem: "A recurring check", idea: "A reusable worksheet" } };
  const cases = [visible, { ...visible, slug: "private", draft: "Open C:\\Users\\Example\\private.txt." },
    { ...visible, slug: "private-feedback", feedback: ["See reference-guidance.md"] },
    { ...visible, slug: "private-finding", findings: [{ severity: "EDITORIAL", kind: "writing",
      action: "See reference-guidance.md" }] }];
  assert.deepEqual(safeEditorialWorkspace(cases), [visible]);
  const html = renderToStaticMarkup(createElement(EditorialWorkspace, { items: safeEditorialWorkspace(cases) }));
  assert.match(html, /A safe draft for editors\./);
  assert.match(html, /NEEDS_CHANGES.*81\/100/);
  assert.match(html, /Narrow the product claim/);
  assert.match(html, /A reusable worksheet/);
  assert.match(html, /RECOMMENDED.*Show a sample configuration/);
  assert.match(html, /EDITORIAL.*Lead with what the reader can accomplish/);
  assert.doesNotMatch(html, /<form|<button|private\.txt/);
  assert.deepEqual(queuePlan({ ...createRun(now, "local"), editorialWorkspace: safeEditorialWorkspace(cases) }, true), []);
  assert.deepEqual(publishDecision({ status: visible.status, confirmed: true, pendingRevision: false, publishedAt: null, now }),
    { ok: false, reason: "status" });
});

test("weekly workspace upload writes only safe inspection records to run history", async (t) => {
  const env = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"] as const;
  const previous = env.map((key) => process.env[key]);
  t.after(() => env.forEach((key, index) => {
    if (previous[index] === undefined) delete process.env[key];
    else process.env[key] = previous[index];
  }));
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:1";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "offline-fixture";
  const requests: Array<{ path: string; method: string | undefined; body: unknown }> = [];
  t.mock.method(globalThis, "fetch", async (input: URL | string, init?: RequestInit) => {
    const url = new URL(input);
    assert.equal(url.origin, "http://127.0.0.1:1");
    requests.push({ path: url.pathname, method: init?.method, body: JSON.parse(String(init?.body)) });
    return new Response(null, { status: 201 });
  });
  const blocked = { slug: "public-fixture", status: "RESEARCH_BLOCKED" as const, title: "Public topic",
    draft: "A draft with a material gap.", score: 81, qa: ["Verify scope."] };
  await rememberRun({ ...createRun(now, "offline"), research: [primary],
    editorialWorkspace: [blocked, { ...blocked, slug: "private-fixture", draft: "C:\\Users\\Example\\private.txt" }] });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].path, "/rest/v1/atlas_weekly_runs");
  assert.equal(requests[0].method, "POST");
  assert.deepEqual((requests[0].body as { state: unknown }).state, { editorialWorkspace: [blocked] });
});
