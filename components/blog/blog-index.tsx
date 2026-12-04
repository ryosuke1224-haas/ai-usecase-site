import type { Metadata } from "next";
import Link from "next/link";
import { NewsletterSignup } from "@/components/newsletter/signup-form";
import {
  ARTICLE_CATEGORIES,
  articleCategoryLabel,
  formatArticleDate,
  isArticleCategory,
  relatedBlueprintLinks,
  selectFeatured,
  type PublicArticle,
} from "@/src/lib/blog/model";
import { loadPublishedArticles } from "@/src/lib/blog/store";
import { SITE_URL } from "@/src/lib/site";

import { articlePath, type ArticleLocale } from "@/src/lib/blog/locale";

export async function blogMetadata(locale: ArticleLocale): Promise<Metadata> {
  const loaded = await loadPublishedArticles(locale);
  const description = locale === "ja" ? "AIニュースや米国テックの動きを、実務目線で短くまとめます。" : "Practical reporting on AI and technology.";
  return {
    title: locale === "ja" ? "ブログ" : "Blog",
    description,
    alternates: { canonical: `${SITE_URL}/${locale}/blog` },
    openGraph: {
      title: locale === "ja" ? "ブログ | AI Use Case Atlas" : "Blog | AI Use Case Atlas",
      description,
      url: `${SITE_URL}/${locale}/blog`,
      type: "website",
    },
    robots: loaded === null ? { index: false, follow: false } : { index: true, follow: true },
  };
}

function ArticleCard({ article, locale }: { article: PublicArticle; locale: ArticleLocale }) {
  const related = relatedBlueprintLinks(article.relatedBlueprints, locale);
  return (
    <article className="rounded-2xl border border-border/80 bg-card p-5">
      <p className="text-xs font-semibold text-accent">{articleCategoryLabel(article.category, locale)}</p>
      <h2 className="mt-2 text-lg font-semibold tracking-tight">
        <Link href={`/${locale}/blog/${article.slug}`} className="hover:underline">
          {article.title}
        </Link>
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-muted">{article.summary}</p>
      <p className="mt-3 text-xs text-muted">{formatArticleDate(article.publishedAt, locale)}</p>
      {related.length > 0 ? (
        <p className="mt-3 text-xs text-foreground">{locale === "ja" ? "関連テンプレート" : "Related Blueprints"}: {related.map((item) => item.titleJa).join("、")}</p>
      ) : null}
    </article>
  );
}

export async function BlogPage(locale: ArticleLocale, {
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const categoryValue = (await searchParams).category ?? "";
  const category = isArticleCategory(categoryValue) ? categoryValue : null;
  const loaded = await loadPublishedArticles(locale);
  const articles = loaded?.filter((article) => (category ? article.category === category : true)) ?? [];
  const featured = category ? articles[0] ?? null : selectFeatured(articles);
  const rest = featured ? articles.filter((article) => article.slug !== featured.slug) : articles;

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
      <p className="text-xs font-semibold text-accent">{locale === "ja" ? "日本語ブログ" : "English blog"}</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">{locale === "ja" ? "ブログ" : "Blog"}</h1>
      <div className="mt-3 max-w-2xl space-y-3 text-sm leading-relaxed text-muted sm:text-base">
        <p>{locale === "ja" ? "AIニュースや米国テックの動きを、実務目線で短くまとめます。" : "Practical reporting on AI and technology."}</p>
        <p>{locale === "ja" ? "「何が変わったのか」だけでなく、「仕事でどう使えるのか」まで、わかりやすく紹介します。" : "Explore what changed and how you can use it at work."}</p>
      </div>

      <nav aria-label={locale === "ja" ? "カテゴリ" : "Categories"} className="mt-6 flex flex-wrap gap-2">
        <Link
          href={articlePath(locale)}
          aria-current={category ? undefined : "page"}
          className={`inline-flex min-h-11 items-center rounded-lg border px-3 text-sm ${category ? "border-border bg-card" : "border-accent bg-accent text-accent-foreground"}`}
        >
          {locale === "ja" ? "すべて" : "All"}
        </Link>
        {ARTICLE_CATEGORIES.map((item) => (
          <Link
            key={item.id}
            href={`/${locale}/blog?category=${item.id}`}
            aria-current={category === item.id ? "page" : undefined}
            className={`inline-flex min-h-11 items-center rounded-lg border px-3 text-sm ${category === item.id ? "border-accent bg-accent text-accent-foreground" : "border-border bg-card"}`}
          >
            {articleCategoryLabel(item.id, locale)}
          </Link>
        ))}
      </nav>

      {loaded === null ? (
        <p className="mt-10 text-sm leading-relaxed text-muted">{locale === "ja" ? "記事を読み込めませんでした。時間をおいて再度開いてください。" : "Articles are temporarily unavailable."}</p>
      ) : articles.length === 0 ? (
        <div className="mt-10 rounded-2xl border border-border/80 bg-card p-6">
          <h2 className="text-lg font-semibold">{locale === "en" ? "No published articles yet" : category ? "このカテゴリの公開記事はまだありません" : "公開中の記事はまだありません"}</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            {locale === "ja" ? "AIニュースや米国テックの動きを、実務目線で短くまとめていきます。" : "Check back for practical reporting on AI and technology."}
          </p>
          {locale === "ja" ? <Link href="/ja/newsletter" className="mt-4 inline-flex text-sm font-medium text-accent hover:underline">
            更新をメールで受け取る
          </Link> : null}
        </div>
      ) : (
        <div className="mt-10 space-y-8">
          {featured ? (
            <section aria-labelledby="featured-heading">
              <h2 id="featured-heading" className="text-sm font-semibold text-muted">
                {locale === "ja" ? "注目" : "Featured"}
              </h2>
              <div className="mt-3">
                <ArticleCard locale={locale} article={featured} />
              </div>
            </section>
          ) : null}
          {rest.length > 0 ? (
            <section aria-labelledby="latest-heading">
              <h2 id="latest-heading" className="text-sm font-semibold text-muted">
                {locale === "ja" ? "最新" : "Latest"}
              </h2>
              <div className="mt-3 grid gap-4">
                {rest.map((article) => (
                  <ArticleCard locale={locale} key={article.slug} article={article} />
                ))}
              </div>
            </section>
          ) : null}
        </div>
      )}

      {locale === "ja" ? <section className="mt-12 rounded-2xl border border-border/80 bg-surface p-5">
        <h2 className="text-lg font-semibold">ニュースレター</h2>
        <NewsletterSignup source="ja-blog" idPrefix="blog" />
      </section> : null}
    </main>
  );
}
