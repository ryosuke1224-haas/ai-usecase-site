import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { LAUNCH_PRODUCTS } from "../../src/lib/payments/launch-catalog";
import { COLLECTIONS_PRODUCT_SLUG } from "../../src/lib/payments/products";
import { sensitiveEditorialText, leaksEditorialCalibration } from "./editorial-safety";
import { isReviewId } from "../../src/lib/admin/review";
import { loadAtlasLocalEnv } from "../atlas-auto/local-env";
import { editorialReviewSettings, improveArticle } from "./editorial-review";
import { readWeeklyState, weeklyDir } from "./files";
import { launchBudget, modelLaunchBudget } from "./launch-budget";
import { reviewItems } from "./qa";
import { weeklyDatabaseClient } from "./remote";
import { stagingDatabaseTarget } from "./run-options";
import { selectWriter } from "./writer";

async function main() {
  const [environment, edition, id, artifactRoot, ...extra] = process.argv.slice(2);
  if ((environment !== "--staging" && environment !== "--production") || !/^\d{4}-W\d{2}(?:-r\d+)?$/.test(edition ?? "") ||
      !isReviewId(id ?? "") || extra.length) {
    throw new Error("Usage: atlas:edition -- (--staging|--production) WEEK DRAFT_ID [ARTIFACT_ROOT]");
  }
  const checkout = process.cwd();
  const target = environment === "--staging" ? stagingDatabaseTarget(process.env.ATLAS_STAGING_CONFIG_ROOT ?? checkout) : undefined;
  const root = artifactRoot ? path.resolve(artifactRoot) : target ? path.join(checkout, "test-results", "atlas-weekly-staging") : checkout;
  if (!target) loadAtlasLocalEnv();
  const db = weeklyDatabaseClient(target);
  const writer = selectWriter();
  if (!db || writer === "none") throw new Error("Configure the database and select a writer first.");
  const state = readWeeklyState(root, edition);
  if (state?.status !== "succeeded") throw new Error("The completed local research edition could not be found.");
  const { data: request, error } = await db.from("articles").select("locale,translation_group,title,summary,body")
    .eq("id", id).eq("status", "DRAFT").single();
  if (error || !request?.translation_group || (request.locale !== "ja" && request.locale !== "en")) {
    throw new Error("Select a translation draft in Admin.");
  }
  const editorText = [request.title, request.summary, request.body].join("\n");
  if (sensitiveEditorialText(editorText) || leaksEditorialCalibration(editorText)) throw new Error("Draft is quarantined.");
  const sibling = state.blogs.find((draft) => draft.translationGroup === request.translation_group &&
    draft.locale !== request.locale && !draft.internal && state.qa.some((qa) => qa.kind === "blog" && qa.slug === draft.slug && qa.pass));
  const primary = state.selected.find((source) => source.canonicalUrl === sibling?.canonicalUrl && !source.internal);
  const report = primary && state.researchReports?.[primary.canonicalUrl];
  if (!sibling || !primary || !report?.sources.length) throw new Error("No eligible sibling with verified local evidence was found.");
  const products = [...LAUNCH_PRODUCTS, { slug: COLLECTIONS_PRODUCT_SLUG, name: "AI Collections Assistant" }];
  const audit = path.join(weeklyDir(root), edition, "missing-editions", id);
  mkdirSync(audit, { recursive: true });
  const event = (file: string, value: unknown) => appendFileSync(path.join(audit, file), JSON.stringify(value) + "\n");
  const budget = modelLaunchBudget(2);
  const result = await launchBudget.run({ budget, onReserve: (role, number) => event("launches.jsonl", { role, number }) },
    () => improveArticle({
      root, edition, primary, research: state.research, report, products, writer, locale: request.locale,
      sibling, editorDraft: request.body ? { title: request.title, summary: request.summary, body: request.body } : undefined, reuseResearchOnly: true, settings: { ...editorialReviewSettings(), rounds: 1 },
      record: (call) => event("calls.jsonl", call),
      verify: (draft, sources) => reviewItems({
        now: new Date(state.startedAt), sources: [...state.research, ...sources], blogs: [draft], newsletter: null,
        blueprints: [], knownUrls: [], knownTitles: [], knownSlugs: products.map((product) => product.slug),
      })[0].reasons,
    }));
  if (!result.draft) throw new Error("The edition did not pass the gates. Review the local editorial artifacts.");
  const draft = result.draft;
  const { data: saved, error: writeError } = await db.from("articles").update({
    title: draft.title, summary: draft.summary, body: draft.body, source_urls: draft.sourceUrls,
    related_blueprints: draft.relatedBlueprints, seo_title: draft.seoTitle, seo_description: draft.seoDescription,
    status: "READY_FOR_REVIEW", review_note: "QA PASS",
  }).eq("id", id).eq("translation_group", request.translation_group).eq("status", "DRAFT").eq("body", request.body).eq("title", request.title).eq("summary", request.summary).select("id");
  if (writeError || saved?.length !== 1) throw new Error("The draft changed concurrently or could not be queued.");
  console.log("Edition is ready for human review.");
}
main().catch((error: unknown) => { console.error(error instanceof Error ? error.message : "Edition failed."); process.exitCode = 1; });
