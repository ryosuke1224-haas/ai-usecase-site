export type ArticleLocale = "ja" | "en";
export type ArticleLanguageMode = ArticleLocale | "both";

export function articlePath(locale: ArticleLocale, slug?: string): string {
  return `/${locale}/blog${slug ? `/${slug}` : ""}`;
}

export function articleLocales(mode: ArticleLanguageMode): ArticleLocale[] {
  return mode === "both" ? ["ja", "en"] : [mode];
}

export function articleLanguageAlternates(
  editions: readonly { locale: ArticleLocale; slug: string }[],
  siteUrl: string,
): Record<string, string> | undefined {
  if (!editions.some((edition) => edition.locale === "ja") || !editions.some((edition) => edition.locale === "en")) return;
  return Object.fromEntries(editions.map(({ locale, slug }) => [locale, siteUrl + articlePath(locale, slug)]));
}
