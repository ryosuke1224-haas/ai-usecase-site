import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { LAUNCH_PRODUCTS } from "../../src/lib/payments/launch-catalog";
import { COLLECTIONS_PRODUCT_SLUG } from "../../src/lib/payments/products";
import { articleLocales, type ArticleLanguageMode } from "../../src/lib/blog/locale";
import { safeEditorialWorkspace } from "../../src/lib/admin/editorial-workspace";
import { assignmentTopic, editorialAssignmentSource, markdownStartingDraft, plannedEditorialLaunches, publicArticleUrls, readEditorialInput, topicList, type ArticleAssignment } from "./article-assignment";
import { writeWeeklyState } from "./files";
import { createRun, weekKey } from "./pipeline";
import { editorialReviewSettings, improveArticle } from "./editorial-review";
import { researchTopic } from "./live-research";
import { launchBudget, modelLaunchBudget } from "./launch-budget";
import { reviewItems } from "./qa";
import { knownQueueKeys, supabaseQueue } from "./remote";
import { stagingDatabaseTarget } from "./run-options";
import { selectWriter } from "./writer";
import type { BlogDraft } from "./types";

const products = [...LAUNCH_PRODUCTS, { slug: COLLECTIONS_PRODUCT_SLUG, name: "AI Collections Assistant" }];

function assignments(mode: string, args: string[], sourceLocale: "ja" | "en"): ArticleAssignment[] {
  if (mode === "topic" && args.length === 1) return [{ topic: assignmentTopic(args[0]) }];
  if (mode === "urls" && args.length >= 2) return [{ topic: assignmentTopic(args[0]), urls: publicArticleUrls(args.slice(1)) }];
  if (mode === "bulk" && args.length === 1) return topicList(readEditorialInput(args[0]));
  if ((mode === "import" || mode === "revise") && args.length === 1) {
    const draft = markdownStartingDraft(readEditorialInput(args[0]));
    return [{ topic: draft.title, drafts: { [sourceLocale]: draft } }];
  }
  if (mode === "collection") {
    const keys = ["api", "delegation", "workspace", "custom-apps"];
    if (args.some((key) => !keys.includes(key)) || new Set(args).size !== args.length) {
      throw new Error("Select distinct collection keys: api, delegation, workspace, custom-apps.");
    }
    return (args.length ? args : keys).map((key) => {
      const dir = path.join("atlas-memory", "editorial-collection", key);
      const read = (locale: "ja" | "en") => markdownStartingDraft(readEditorialInput(path.join(dir, locale + ".md")));
      const en = read("en");
      return { topic: en.title, drafts: { en, ja: read("ja") } };
    });
  }
  throw new Error("Use topic TOPIC, urls TOPIC URL..., bulk FILE, import FILE, revise FILE, or collection.");
}

async function main() {
  const [mode, ...tokens] = process.argv.slice(2);
  let language: ArticleLanguageMode = "both";
  let sourceLocale: "ja" | "en" = "ja";
  let maximum = 10;
  let destination = "offline";
  const positionals: string[] = [];
  const seen = new Set<string>();
  for (const token of tokens) {
    if (!token.startsWith("--")) { positionals.push(token); continue; }
    const [flag, value] = token.split("=");
    if (seen.has(flag)) throw new Error("Use each option only once.");
    seen.add(flag);
    if (flag === "--language" && (value === "ja" || value === "en" || value === "both")) language = value;
    else if (flag === "--source-language" && (value === "ja" || value === "en")) sourceLocale = value;
    else if (flag === "--max-model-launches" && /^(?:[1-9][0-9]?|100)$/.test(value ?? "")) maximum = Number(value);
    else if (flag === "--run" && !value && destination === "offline") destination = "local";
    else if (flag === "--stage" && !value && destination === "offline") destination = "staging";
    else throw new Error("Unknown, invalid, or incompatible editorial option.");
  }
  const jobs = assignments(mode, positionals, sourceLocale);
  if (destination !== "offline" && plannedEditorialLaunches(jobs.length, language) > maximum) {
    throw new Error("The launch cap does not cover one research call and one writing/review pair per requested edition.");
  }
  const writer = selectWriter();
  if (destination !== "offline" && writer === "none") throw new Error("Set ATLAS_WRITER to codex or cursor for a model run.");
  const target = destination === "staging" ? stagingDatabaseTarget(process.env.ATLAS_STAGING_CONFIG_ROOT ?? process.cwd()) : undefined;
  const root = path.resolve("test-results", "atlas-editorial-on-demand", randomUUID());
  mkdirSync(root, { recursive: true });
  const output = (file: string, data: unknown) => writeFileSync(path.join(root, file), JSON.stringify(data, null, 2) + "\n");
  output("assignments.json", { status: "DRAFT", language, jobs });
  console.log("Local artifacts:", root);
  if (destination === "offline" || writer === "none") return;

  const now = new Date();
  const edition = weekKey(now);
  const budget = modelLaunchBudget(maximum);
  const event = (file: string, data: unknown) => appendFileSync(path.join(root, file), JSON.stringify(data) + "\n");
  const queue = target && supabaseQueue(target);
  const known = target ? await knownQueueKeys(target) : { urls: [], titles: [] };
  const outcomes = [];
  const reusable = createRun(now, path.basename(root), edition);
  for (const job of jobs) {
    const primary = editorialAssignmentSource(job.topic, now);
    const result = await launchBudget.run({ budget, onReserve: (role, number) =>
      event("launches.jsonl", { role, number, topic: primary.canonicalUrl }) }, async () => {
      const record = (call: unknown) => event("calls.jsonl", call);
      const report = await researchTopic({ primary, writer, cwd: root, requestedUrls: job.urls, record });
      reusable.selected.push(primary);
      reusable.research.push(primary);
      reusable.researchReports = { ...reusable.researchReports, [primary.canonicalUrl]: report };
      const rows = [];
      let sibling: BlogDraft | undefined;
      for (const locale of articleLocales(language)) {
        if (!report.sources.length) {
          rows.push({ locale, status: "RESEARCH_BLOCKED", research: report.limitations });
          continue;
        }
        const result = await improveArticle({
          root, edition, primary, report, research: report.sources, products, writer, locale, sibling,
          editorDraft: job.drafts?.[locale] ?? job.drafts?.ja ?? job.drafts?.en, reuseResearchOnly: true,
          settings: { ...editorialReviewSettings(), rounds: 1 }, record,
          verify: (draft, sources) => reviewItems({
            now, sources: [primary, ...sources], blogs: [draft], newsletter: null, blueprints: [],
            knownUrls: known.urls, knownTitles: known.titles, knownSlugs: products.map(({ slug }) => slug),
          })[0].reasons,
        });
        if (result.draft) {
          sibling ??= result.draft;
          reusable.blogs.push(result.draft);
          reusable.qa.push({ kind: "blog", slug: result.draft.slug, pass: true, reasons: [] });
          const queued = queue ? await queue.insert({ kind: "blog", draft: result.draft }) : undefined;
          rows.push({ locale, status: "READY_FOR_REVIEW", queued, history: result.historyDir, workspace: safeEditorialWorkspace([result.workspace])[0] });
        } else {
          rows.push({ locale, status: result.workspace.status, history: result.historyDir, workspace: safeEditorialWorkspace([result.workspace])[0] });
        }
      }
      return rows;
    });
    outcomes.push({ topic: job.topic, editions: result });
    output("outcomes.json", { launches: budget.used, outcomes });
  }
  writeWeeklyState(root, { ...reusable, stage: "DONE", status: "succeeded" }, true);
  console.log("Research edition:", edition);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Editorial run failed.");
  process.exitCode = 1;
});
