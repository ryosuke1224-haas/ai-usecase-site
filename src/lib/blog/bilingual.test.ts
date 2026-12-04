import assert from "node:assert/strict";
import test from "node:test";
import { articleLanguageAlternates, articleLocales, articlePath } from "./locale";
import { parsePublicArticle, publishedSitemapPaths } from "./model";
import { safePreviewPath } from "../admin/review";
import { safeEditorialWorkspace } from "../admin/editorial-workspace";

test("article paths preserve Japanese URLs and link only pairs of published editions", () => {
  const date = "2026-12-04T02:00:00.000Z";
  const base = { id: "test", slug: "topic", category: "ai-news", title: "Title", summary: "Summary", body: "Body",
    status: "PUBLISHED", published_at: date };
  const ja = parsePublicArticle(base);
  const en = parsePublicArticle({ ...base, locale: "en", status: "DRAFT" });
  assert.equal(ja?.locale, "ja");
  assert.equal(en, null);
  assert.equal(articleLanguageAlternates([{ locale: "ja", slug: "topic" }], "https://example.com"), undefined);
  assert.deepEqual(articleLanguageAlternates([{ locale: "ja", slug: "topic" }, { locale: "en", slug: "topic-en" }], "https://example.com"), {
    ja: "https://example.com/ja/blog/topic", en: "https://example.com/en/blog/topic-en",
  });
  assert.deepEqual(publishedSitemapPaths([
    { slug: "topic", status: "PUBLISHED", publishedAt: date },
    { slug: "topic-en", locale: "en", status: "APPROVED", publishedAt: null },
  ]), ["/ja/blog/topic"]);
  assert.equal(safePreviewPath(articlePath("en", "topic-en")), "/en/blog/topic-en");
  assert.deepEqual(articleLocales("both"), ["ja", "en"]);
});

test("English workspace entries remain subject to the same privacy filter", () => {
  assert.deepEqual(safeEditorialWorkspace([{ locale: "en", slug: "unsafe", title: "Private", status: "NEEDS_CHANGES",
    draft: "SUPABASE_SERVICE_ROLE_KEY=sb_secret_credential_do_not_expose" }]), []);
});
