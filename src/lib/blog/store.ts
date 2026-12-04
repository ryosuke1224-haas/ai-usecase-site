import "server-only";

import { createServiceRoleClient } from "@/src/lib/supabase/admin";
import type { ArticleLocale } from "./locale";
import { parsePublicArticle, type PublicArticle } from "./model";

const PUBLIC_COLUMNS =
  "locale, translation_group, id, slug, title, summary, body, category, source_urls, related_blueprints, status, published_at, featured, display_author, seo_title, seo_description, updated_at";

export async function loadPublishedArticles(locale: ArticleLocale = "ja"): Promise<PublicArticle[] | null> {
  try {
    const supabase = createServiceRoleClient();
    const { data, error } = await supabase
      .from("articles")
      .select(PUBLIC_COLUMNS)
      .eq("locale", locale)
      .eq("status", "PUBLISHED")
      .order("published_at", { ascending: false });
    if (error || !data) return null;
    return data.flatMap((row) => {
      const article = parsePublicArticle(row as Record<string, unknown>);
      return article ? [article] : [];
    });
  } catch {
    return null;
  }
}

export async function loadPublishedArticle(slug: string, locale: ArticleLocale = "ja"): Promise<PublicArticle | null> {
  try {
    const supabase = createServiceRoleClient();
    const { data, error } = await supabase
      .from("articles")
      .select(PUBLIC_COLUMNS)
      .eq("locale", locale)
      .eq("slug", slug)
      .eq("status", "PUBLISHED")
      .maybeSingle();
    if (error || !data) return null;
    return parsePublicArticle(data as Record<string, unknown>);
  } catch {
    return null;
  }
}

/** Status only. Bodies and titles stay off the operations dashboard counts. */
export async function loadSitemapArticles(): Promise<{ slug: string; locale: ArticleLocale; translationGroup: string | null; status: string; publishedAt: string | null }[]> {
  try {
    const supabase = createServiceRoleClient();
    const { data, error } = await supabase
      .from("articles")
      .select("slug, locale, translation_group, status, published_at")
      .eq("status", "PUBLISHED");
    if (error || !data) return [];
    return data.flatMap((row) => {
      const record = row as { slug?: unknown; locale?: unknown; translation_group?: unknown; status?: unknown; published_at?: unknown };
      if (typeof record.slug !== "string" || typeof record.status !== "string") return [];
      return [{
        slug: record.slug,
        locale: record.locale === "en" ? "en" as const : "ja" as const,
        translationGroup: typeof record.translation_group === "string" ? record.translation_group : null,
        status: record.status,
        publishedAt: typeof record.published_at === "string" ? record.published_at : null,
      }];
    });
  } catch {
    return [];
  }
}

export type ArticleReviewRow = {
  locale: ArticleLocale;
  translationGroup: string | null;
  id: string;
  slug: string;
  title: string;
  summary: string;
  status: string;
  reviewNote: string | null;
  createdAt: string | null;
  relatedBlueprints: string[];
  sourceUrls: string[];
  body: string;
  editorialNote: string;
  proposedBody: string | null;
  editorialAppliedNote: string | null;
  publishedAt: string | null;
  editorialEnabled: boolean;
};

const REVIEW_COLUMNS = "id, slug, title, summary, status, review_note, created_at, related_blueprints, source_urls";
const EDITORIAL_COLUMNS = `locale, translation_group, ${REVIEW_COLUMNS}, body, editorial_note, proposed_body, editorial_applied_note, published_at`;

function articleReviewRow(record: Record<string, unknown>, editorialEnabled: boolean): ArticleReviewRow | null {
  if (typeof record.id !== "string" || typeof record.title !== "string" || typeof record.status !== "string") return null;
  const related = Array.isArray(record.related_blueprints)
    ? record.related_blueprints.filter((item): item is string => typeof item === "string")
    : [];
  const sourceUrls = Array.isArray(record.source_urls)
    ? record.source_urls.filter((item): item is string => typeof item === "string" && item.startsWith("https://")).slice(0, 8)
    : [];
  return {
    id: record.id,
    locale: record.locale === "en" ? "en" : "ja",
    translationGroup: typeof record.translation_group === "string" ? record.translation_group : null,
    slug: typeof record.slug === "string" ? record.slug : "",
    title: record.title,
    summary: typeof record.summary === "string" ? record.summary : "",
    status: record.status,
    reviewNote: typeof record.review_note === "string" ? record.review_note : null,
    createdAt: typeof record.created_at === "string" ? record.created_at : null,
    relatedBlueprints: related,
    sourceUrls,
    body: typeof record.body === "string" ? record.body : "",
    editorialNote: typeof record.editorial_note === "string" ? record.editorial_note : "",
    proposedBody: typeof record.proposed_body === "string" ? record.proposed_body : null,
    editorialAppliedNote: typeof record.editorial_applied_note === "string" ? record.editorial_applied_note : null,
    publishedAt: typeof record.published_at === "string" ? record.published_at : null,
    editorialEnabled,
  };
}

export async function loadArticleReviews(): Promise<ArticleReviewRow[] | null> {
  try {
    const supabase = createServiceRoleClient();
    const extended = await supabase.from("articles").select(EDITORIAL_COLUMNS).limit(200);
    const editorialEnabled = !extended.error;
    const data = editorialEnabled
      ? extended.data
      : (await supabase.from("articles").select(REVIEW_COLUMNS).limit(200)).data;
    if (!data) return null;
    return data.flatMap((row) => {
      const parsed = articleReviewRow(row as Record<string, unknown>, editorialEnabled);
      return parsed ? [parsed] : [];
    });
  } catch {
    return null;
  }
}

export async function updateArticleReview(
  id: string,
  fromStatus: string,
  toStatus: string,
  note: string,
): Promise<"saved" | "missing" | "unavailable"> {
  try {
    const supabase = createServiceRoleClient();
    const { data, error } = await supabase
      .from("articles")
      .update({ status: toStatus, review_note: note || null })
      .eq("id", id)
      .eq("status", fromStatus)
      .select("id");
    if (error) return "unavailable";
    return data && data.length > 0 ? "saved" : "missing";
  } catch {
    return "unavailable";
  }
}

async function updateArticleFields(
  id: string,
  fromStatus: string,
  values: Record<string, string | null>,
): Promise<"saved" | "missing" | "unavailable"> {
  try {
    const supabase = createServiceRoleClient();
    const { data, error } = await supabase
      .from("articles")
      .update(values)
      .eq("id", id)
      .eq("status", fromStatus)
      .select("id");
    if (error) return "unavailable";
    return data && data.length > 0 ? "saved" : "missing";
  } catch {
    return "unavailable";
  }
}

export function saveArticleEditorialNote(id: string, fromStatus: string, note: string) {
  return updateArticleFields(id, fromStatus, { editorial_note: note });
}

export function saveArticleProposal(id: string, fromStatus: string, proposedBody: string) {
  return updateArticleFields(id, fromStatus, { proposed_body: proposedBody });
}

export function clearArticleProposal(id: string, fromStatus: string) {
  return updateArticleFields(id, fromStatus, { proposed_body: null });
}

export function acceptArticleProposal(
  id: string,
  fromStatus: string,
  toStatus: string,
  body: string,
  appliedNote: string,
) {
  return updateArticleFields(id, fromStatus, {
    body,
    editorial_applied_note: appliedNote,
    proposed_body: null,
    status: toStatus,
  });
}

export function publishApprovedArticle(id: string, publishedAt: string) {
  return updateArticleFields(id, "APPROVED", { status: "PUBLISHED", published_at: publishedAt });
}

export async function loadArticleStatuses(): Promise<{ status: string }[] | null> {
  try {
    const supabase = createServiceRoleClient();
    const { data, error } = await supabase.from("articles").select("status").limit(1000);
    if (error || !data) return null;
    return data.flatMap((row) => {
      const status = (row as { status?: unknown }).status;
      return typeof status === "string" ? [{ status }] : [];
    });
  } catch {
    return null;
  }
}

export async function loadPublishedArticlePair(article: PublicArticle): Promise<PublicArticle[]> {
  if (!article.translationGroup) return [article];
  try {
    const { data, error } = await createServiceRoleClient().from("articles")
      .select(PUBLIC_COLUMNS).eq("translation_group", article.translationGroup).eq("status", "PUBLISHED");
    if (!error && data) return data.flatMap((row) => {
      const edition = parsePublicArticle(row as Record<string, unknown>);
      return edition ? [edition] : [];
    });
  } catch { /* The primary article remains available. */ }
  return [article];
}

export async function createMissingArticleDraft(id: string): Promise<boolean> {
  const { data, error } = await createServiceRoleClient().rpc("create_article_edition_draft", { source_id: id });
  return !error && typeof data === "string";
}

export async function approveArticleEditions(group: string): Promise<string[]> {
  const { data, error } = await createServiceRoleClient().rpc("approve_article_editions", { group_id: group });
  return !error && Array.isArray(data) ? data : [];
}

export async function saveEditionDraft(id: string, title: string, summary: string, body: string): Promise<boolean> {
  const { data, error } = await createServiceRoleClient().from("articles")
    .update({ title, summary, body, seo_title: title.slice(0, 60), seo_description: summary.slice(0, 140) })
    .eq("id", id).eq("status", "DRAFT").not("translation_group", "is", null).select("id");
  return !error && data?.length === 1;
}
