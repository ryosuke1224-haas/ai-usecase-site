import assert from "node:assert/strict";
import test from "node:test";
import { editorialAssignmentSource, markdownStartingDraft, plannedEditorialLaunches, publicArticleUrls, topicList } from "./article-assignment";
import { researchTopic } from "./live-research";
import { researchPackage } from "./research-package";
import { reviewItems } from "./qa";

const now = new Date("2026-12-04T12:00:00Z");
const primary = editorialAssignmentSource("Reading sales data through an API", now);
const url = "https://developers.openai.com/api/docs/guides/function-calling";
const excerpt = "The application executes the function and returns the output as part of the tool calling flow.";
const evidence = { url, canonicalUrl: url, publisher: "OpenAI", title: "Function calling", summary: excerpt,
  supplementFor: primary.canonicalUrl, publishedAt: null, retrievedAt: now.toISOString(), relevance: 60,
  implication: "Explains how the application handles tool calls." };

test("on-demand imports and bulk inputs fail closed on possible credentials", () => {
  assert.throws(() => markdownStartingDraft("# Private material\n\nSUPABASE_SERVICE_ROLE_KEY=sb_secret_fixture_not_for_public_display"), /quarantined/);
  assert.throws(() => topicList("Use the file C:\\Users\\owner\\private.txt"), /private/);
  assert.throws(() => publicArticleUrls(["https://127.0.0.1/admin"]), /supported/);
  assert.throws(() => publicArticleUrls([url + "?token=opaque"]), /supported/);
  assert.equal(topicList("Compare inventory exports\nCompare inventory exports\nReconcile invoice data").length, 2);
  assert.equal(plannedEditorialLaunches(4, "both"), 20);
  assert.equal(plannedEditorialLaunches(4, "ja"), 12);
  assert.equal(markdownStartingDraft("# A public draft\n\nStart with a plain example.").title, "A public draft");
});

test("an assignment is never included in either language's factual source package", () => {
  const input = { root: ".", edition: "2026-W49", primary, research: [evidence], products: [], report: { sources: [evidence], queries: [], limitations: [] } };
  const ja = researchPackage({ ...input, locale: "ja" });
  const en = researchPackage({ ...input, locale: "en" });
  assert.equal(ja.candidate.translationGroup, en.candidate.translationGroup);
  assert.deepEqual(ja.sources, en.sources);
  assert.deepEqual(en.candidate.sourceUrls, [url]);
  assert.deepEqual(en.candidate.verifiedEvidenceUrls, [url]);
  const result = reviewItems({
    now, sources: [primary, evidence], blogs: [{
      slug: "example-en", locale: "en", title: "Delegate the morning sales report", summary: "Start with one read-only operation.",
      body: "A sales analyst can compare a morning brief with yesterday?s signed report. Keep the original spreadsheet open during the pilot. If the totals differ, ask the analyst to check whether refunds landed late.\n\n[Function calling](" + url + ")",
      editorialTakeaway: "Compare the new output with a trusted report before scheduling it.",
      category: "practical-ai", status: "READY_FOR_REVIEW", seoTitle: "Delegate a sales report", seoDescription: "An example.",
      editorialType: "practical-tip", sourceUrls: [url], canonicalUrl: primary.canonicalUrl, relatedBlueprints: [],
    }], newsletter: null, blueprints: [], knownSlugs: [], knownTitles: [], knownUrls: [],
  });
  assert.equal(result[0].pass, true, result[0].reasons.join(", "));
});

test("URL mode fails closed if any supplied public page lacks verified evidence", async () => {
  const input = { primary, cwd: ".", writer: "codex" as const,
    search: async () => [{ url, excerpt, relevance: evidence.implication }],
    fetchPage: async () => new Response("<title>Function calling</title><p>" + excerpt + "</p>", { headers: { "content-type": "text/html" } }),
  };
  const good = await researchTopic({ ...input, requestedUrls: [url] });
  assert.equal(good.sources.length, 1);
  const incomplete = await researchTopic({ ...input, requestedUrls: [url, "https://ai.google.dev/gemini-api/docs"] });
  assert.equal(incomplete.sources.length, 0);
  assert.match(incomplete.limitations.join(" "), /requested URL did not pass/);
});
