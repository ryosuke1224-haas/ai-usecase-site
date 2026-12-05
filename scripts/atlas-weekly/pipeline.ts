import { articleLocales } from "../../src/lib/blog/locale";
import { blueprintCandidates, newsletterDraft, type KnownProduct } from "./drafts";
import { fieldNoteSources } from "./editorial-brief";
import { improveArticle, type editorialReviewSettings } from "./editorial-review";
import { blogTopicStrength, reviewItems } from "./qa";
import { editorialPool, selectEdition, sourceSlug } from "./research";
import { researchPackage, saveResearchPackage } from "./research-package";
import { writeArticle, type Writer } from "./writer";
import type { RecordAgentCall } from "./agent-settings";
import { safeEditorialWorkspace } from "../../src/lib/admin/editorial-workspace";
import { sensitiveEditorialText } from "./editorial-safety";
import { remainingModelLaunches, withCandidateBudget, withLaunchPurpose } from "./launch-budget";
import {
  WEEKLY_STAGES,
  emptyCounts,
  type BlogDraft,
  type QaDecision,
  type QueueInsert,
  type QueueWrite,
  type ResearchReport,
  type SourceRecord,
  type WeeklyStage,
  type WeeklyState,
} from "./types";

export type { KnownProduct };

export type WeeklyDeps = {
  root: string;
  writer?: Writer;
  writeArticle?: typeof writeArticle;
  now: Date;
  products: readonly KnownProduct[];
  knownUrls: readonly string[];
  knownTitles: readonly string[];
  fetchSources?: () => Promise<WeeklyState["research"]>;
  planTopics?: (pool: readonly SourceRecord[]) => Promise<SourceRecord[]>;
  enrichTopic?: (primary: SourceRecord) => Promise<ResearchReport>;
  editorialReview?: ReturnType<typeof editorialReviewSettings>;
  recordAgentCall?: RecordAgentCall;
  maxCandidates?: number;
  queue?: QueueWrite;
  dryRun?: boolean;
};

export function weekKey(date: Date): string {
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

export function createRun(now: Date, runId: string, weekKeyOverride?: string): WeeklyState {
  const stamp = now.toISOString();
  return {
    writerVersion: 1,
    runId,
    weekKey: weekKeyOverride ?? weekKey(now),
    stage: "RESEARCH",
    status: "running",
    startedAt: stamp,
    finishedAt: null,
    updatedAt: stamp,
    counts: emptyCounts(),
    errors: [],
    completed: [],
    research: [],
    selected: [],
    blogs: [],
    newsletter: null,
    blueprints: [],
    qa: [],
    queued: [],
  };
}

/** Strip a rerun suffix so tip rotation still follows the ISO week. */
export function baseWeekKey(value: string): string {
  return value.replace(/-r\d+$/i, "");
}

/** Next explicit edition key for the same ISO week, e.g. 2026-W47 → 2026-W47-r2. */
export function nextRerunWeekKey(existingKeys: readonly string[], base: string): string {
  const escaped = base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`^${escaped}(?:-r(\\d+))?$`, "i");
  let highest = 0;
  for (const key of existingKeys) {
    const match = pattern.exec(key);
    if (!match) continue;
    highest = Math.max(highest, match[1] ? Number(match[1]) : 1);
  }
  return `${base}-r${highest + 1}`;
}

function nextStage(stage: WeeklyStage): WeeklyStage | "DONE" {
  const index = WEEKLY_STAGES.indexOf(stage);
  return WEEKLY_STAGES[index + 1] ?? "DONE";
}

function fail(state: WeeklyState, now: Date, message: string): WeeklyState {
  return {
    ...state,
    status: "failed",
    errors: [...state.errors, message].slice(-20),
    updatedAt: now.toISOString(),
  };
}

function finishStage(state: WeeklyState, stage: WeeklyStage, now: Date, patch: Partial<WeeklyState>): WeeklyState {
  const completed = state.completed.includes(stage) ? state.completed : [...state.completed, stage];
  const upcoming = nextStage(stage);
  return {
    ...state,
    ...patch,
    completed,
    stage: upcoming,
    status: upcoming === "DONE" ? "succeeded" : "running",
    finishedAt: upcoming === "DONE" ? now.toISOString() : null,
    updatedAt: now.toISOString(),
  };
}

export function queuePlan(state: WeeklyState, requireEditorialReview = false): QueueInsert[] {
  const passing = new Set(state.qa.filter((item) => item.pass).map((item) => `${item.kind}:${item.slug}`));
  const items: QueueInsert[] = [];
  for (const draft of state.blogs) {
    if (!draft.internal && passing.has(`blog:${draft.slug}`)
        && (!requireEditorialReview || state.editorialRuns?.[draft.slug]?.accepted)) items.push({ kind: "blog", draft });
  }
  // A saved newsletter can predate the reviewer. Queue it only if every public QA survivor was reviewed.
  const allPublicSurvivorsReviewed = !requireEditorialReview || (items.length > 0
    && state.blogs.every((draft) => draft.internal || !passing.has(`blog:${draft.slug}`) || state.editorialRuns?.[draft.slug]?.accepted));
  if (state.newsletter && allPublicSurvivorsReviewed && passing.has(`newsletter:${state.newsletter.slug}`)) {
    items.push({ kind: "newsletter", draft: state.newsletter });
  }
  for (const draft of state.blueprints) {
    if (passing.has(`blueprint:${draft.slug}`)) items.push({ kind: "blueprint", draft });
  }
  return items;
}

export async function advance(state: WeeklyState, deps: WeeklyDeps): Promise<WeeklyState> {
  if (state.status === "succeeded" && state.stage === "DONE") return state;
  const now = deps.now;
  const active = state.status === "running" ? state : { ...state, status: "running" as const };
  const stage = active.stage === "DONE" ? "REVIEW_QUEUE" : active.stage;
  try {
    if (stage === "RESEARCH") {
      if (!deps.fetchSources) return fail(active, now, "Research fetcher is not configured.");
      const research = await deps.fetchSources();
      if (research.length === 0 && !deps.planTopics && !fieldNoteSources(deps.root, now.toISOString(), deps.dryRun).length) {
        return fail(active, now, "No sources were retrieved.");
      }
      return finishStage(active, stage, now, {
        research,
        counts: { ...active.counts, researched: research.length },
      });
    }
    if (stage === "SELECT") {
      const notes = fieldNoteSources(deps.root, now.toISOString(), deps.dryRun);
      const candidates = deps.planTopics
        ? await deps.planTopics(editorialPool(active.research, notes, deps.knownUrls, now.toISOString()))
        : [...selectEdition(active.research, active.weekKey, deps.knownUrls, now.toISOString()), ...notes.slice(0, 2)];
      const selected = candidates.slice(0, deps.maxCandidates ?? candidates.length);
      const research = [...new Map([...active.research, ...selected].map((item) => [item.canonicalUrl, item])).values()];
      return finishStage(active, stage, now, {
        selected,
        research,
        counts: { ...active.counts, selected: selected.length },
      });
    }
    if (stage === "RESEARCH_PACKAGE" || stage === "BLOG_DRAFT") {
      const reports = { ...active.researchReports };
      let selected = active.selected;
      const enrichTopic = deps.enrichTopic;
      if (stage === "RESEARCH_PACKAGE" && enrichTopic) {
        selected = [];
        for (const primary of active.selected) {
          const withinShare = <T>(run: () => T) => withCandidateBudget(
            sourceSlug(active.weekKey, primary.canonicalUrl), active.selected.length, run);
          const report = reports[primary.canonicalUrl] ?? await withinShare(() =>
            remainingModelLaunches() >= 3
              ? withLaunchPurpose("initial topic research", () => enrichTopic(primary))
              : { sources: [], queries: [], limitations: ["Candidate budget cannot cover research, drafting, and independent review."] });
          reports[primary.canonicalUrl] = report;
          const alternative = primary.editorialPlan?.alternativeAngle;
          if (!primary.internal && !primary.evergreen && !report.sources.length && alternative && primary.editorialPlan &&
              !sensitiveEditorialText([primary.title, alternative].join("\n"))) {
            const candidate = { ...primary, editorialPlan: { ...primary.editorialPlan,
              question: alternative, thesis: alternative, readerValue: alternative,
              queries: [`"${primary.title}" official documentation`, alternative].map((query) => query.slice(0, 220)) } };
            const recovery = await withinShare(() => remainingModelLaunches() >= 3
              ? withLaunchPurpose("alternative angle research", () => enrichTopic(candidate))
              : undefined);
            if (!recovery) {
              reports[primary.canonicalUrl] = { ...report, limitations: [...report.limitations,
                "Alternative-angle research deferred to preserve a draft and review pair."] };
              selected.push(primary);
              continue;
            }
            reports[primary.canonicalUrl] = { ...recovery, queries: [...new Set([...report.queries, ...recovery.queries])],
              limitations: [...report.limitations, "Tried the alternative editorial angle with a new public search.", ...recovery.limitations] };
            selected.push(recovery.sources.length ? candidate : primary);
          } else {
            selected.push(primary);
          }
        }
      }
      const inputs = selected.map((primary) => ({
        root: deps.root,
        edition: active.weekKey,
        primary,
        research: [...(reports[primary.canonicalUrl]?.sources ?? []), ...active.research],
        report: reports[primary.canonicalUrl],
        products: deps.products,
      }));
      const packages = inputs.map(researchPackage);
      if (stage === "RESEARCH_PACKAGE") {
        for (const pkg of packages) saveResearchPackage(pkg);
        const selectedByUrl = new Map(selected.map((primary) => [primary.canonicalUrl, primary]));
        return finishStage(active, stage, now, { selected, researchReports: reports,
          research: active.research.map((source) => selectedByUrl.get(source.canonicalUrl) ?? source) });
      }

      const blogs: BlogDraft[] = [];
      const pendingDrafts: string[] = [];
      const writerRejections: QaDecision[] = [];
      const write = deps.writeArticle ?? writeArticle;
      const editorialRuns = { ...active.editorialRuns };
      const workspace = [];
      for (const [index, pkg] of packages.entries()) {
        const locales = articleLocales(active.language ?? "ja");
        let sibling: BlogDraft | undefined;
        for (const [editionIndex, locale] of locales.entries()) {
          const editionInput = { ...inputs[index], locale, sibling, report: reports[inputs[index].primary.canonicalUrl] };
          const editionPackage = locale === "ja" ? pkg : researchPackage(editionInput);
          const { candidate, brief } = editionPackage;
          if (locale === "en") saveResearchPackage(editionPackage);
          if (brief.editorial.rejection) {
            writerRejections.push({ kind: "blog", slug: candidate.id, pass: false, reasons: [brief.editorial.rejection] });
            if (!inputs[index].primary.internal) workspace.push({
              slug: candidate.id, title: inputs[index].primary.title, status: "RESEARCH_BLOCKED",
              qa: [brief.editorial.rejection], research: reports[candidate.primaryUrl]?.limitations.slice(0, 30),
              revisions: ["Find directly relevant verified evidence or assign a narrower angle."],
            });
            continue;
          }
          const { writer, editorialReview: settings } = deps;
          if (settings && writer && writer !== "none") {
            const result = await withCandidateBudget(pkg.candidate.id, packages.length, () => improveArticle({
              ...editionInput, writer, settings, write, record: deps.recordAgentCall,
              reserveForSibling: editionIndex === 0 && locales.length === 2 ? 2 : 0,
              reuseResearchOnly: editionIndex > 0,
              verify: (draft, sources) => reviewItems({
                now, sources: [...active.research, ...sources], blogs: [draft], newsletter: null,
                blueprints: [], knownUrls: deps.knownUrls, knownTitles: deps.knownTitles,
                knownSlugs: deps.products.map((product) => product.slug),
              })[0],
            }));
            reports[candidate.primaryUrl] = result.report;
            if (!inputs[index].primary.internal) workspace.push(result.workspace);
            editorialRuns[candidate.id] = { accepted: Boolean(result.draft), score: result.score, quality: result.quality, ...result.calls };
            if (result.draft) {
              sibling ??= result.draft;
              blogs.push(result.draft);
            }
            else writerRejections.push({ kind: "blog", slug: candidate.id, pass: false, reasons: [result.reason] });
            continue;
          }
          const outcome = await withCandidateBudget(candidate.id, packages.length,
            () => write({ writer: writer ?? "none", candidate, record: deps.recordAgentCall }));
          if (outcome.status === "failed") return fail(active, now, `${candidate.id}: ${outcome.reason}`);
          if (outcome.status === "pending") pendingDrafts.push(candidate.id);
          if (outcome.status === "draft") blogs.push(outcome.draft);
          if (outcome.status === "rejected") {
            writerRejections.push({ kind: "blog", slug: candidate.id, pass: false, reasons: [outcome.reason] });
          }
        }
      }
      if (pendingDrafts.length > 0) return { ...active, pendingDrafts, updatedAt: now.toISOString() };
      return finishStage(active, stage, now, {
        pendingDrafts,
        writerRejections,
        researchReports: reports,
        editorialRuns,
        editorialWorkspace: safeEditorialWorkspace(workspace),
        blogs,
        counts: { ...active.counts, blogs: blogs.length },
      });
    }
    if (stage === "NEWSLETTER_DRAFT") {
      // Retain this checkpoint for saved editions. Draft the digest after article QA.
      return finishStage(active, stage, now, {});
    }
    if (stage === "BLUEPRINT_CANDIDATES") {
      const blueprints = blueprintCandidates(active.selected.filter((source) => !source.internal), deps.products, active.weekKey);
      return finishStage(active, stage, now, {
        blueprints,
        counts: { ...active.counts, blueprints: blueprints.length },
      });
    }
    if (stage === "QA") {
      const qaWithoutLetter = reviewItems({
        now,
        sources: [...active.research, ...Object.values(active.researchReports ?? {}).flatMap((report) => report.sources)],
        blogs: active.blogs,
        newsletter: null,
        blueprints: active.blueprints,
        knownUrls: deps.knownUrls,
        knownSlugs: deps.products.map((product) => product.slug),
        knownTitles: deps.knownTitles,
      });
      const passingBlogs = active.blogs.filter((blog) =>
        !blog.internal && (!deps.editorialReview || active.editorialRuns?.[blog.slug]?.accepted)
          && qaWithoutLetter.some((item) => item.kind === "blog" && item.slug === blog.slug && item.pass),
      );
      const byUrl = new Map(active.research.map((source) => [source.canonicalUrl, source]));
      passingBlogs.sort((left, right) => blogTopicStrength(right, byUrl.get(right.canonicalUrl))
        - blogTopicStrength(left, byUrl.get(left.canonicalUrl)));
      const newsletter = newsletterDraft(active.weekKey, passingBlogs.filter((blog) => blog.locale !== "en"));
      const passingUrls = new Set(passingBlogs.flatMap((blog) => blog.sourceUrls));
      const qa = [...(active.writerRejections ?? []), ...qaWithoutLetter];
      const editorialWorkspace = active.editorialWorkspace?.map((item) => {
        const decision = qa.find((decision) => decision.kind === "blog" && decision.slug === item.slug);
        const reasons = decision?.reasons ?? [];
        return reasons.length && item.status === "READY_FOR_REVIEW"
          ? { ...item, status: "NEEDS_CHANGES" as const, qa: [...new Set([...(item.qa ?? []), ...reasons])].slice(0, 20),
            findings: [...(decision?.findings ?? []), ...(item.findings ?? [])].slice(0, 20) }
          : item;
      });
      if (newsletter) {
        const reasons: string[] = [];
        if (newsletter.sourceUrls.some((url) => !passingUrls.has(url))) reasons.push("newsletter cites evidence outside passing articles");
        qa.push({ kind: "newsletter", slug: newsletter.slug, pass: reasons.length === 0, reasons });
      }
      return finishStage(active, stage, now, {
        newsletter,
        qa,
        editorialWorkspace,
        counts: {
          ...active.counts,
          newsletter: newsletter ? 1 : 0,
          qaPassed: qa.filter((item) => item.pass).length,
          qaRejected: qa.filter((item) => !item.pass).length,
        },
      });
    }
    const plan = queuePlan(active, Boolean(deps.editorialReview));
    if (deps.dryRun) return finishStage(active, "REVIEW_QUEUE", now, {});
    if (!deps.queue) return fail(active, now, "Review Queue storage is not configured.");
    const queued = [...active.queued];
    let inserted = 0;
    let duplicates = 0;
    for (const item of plan) {
      const slug = item.draft.slug;
      if (item.draft.status !== "READY_FOR_REVIEW") throw new Error("Weekly queue refused a status other than review.");
      if (queued.includes(slug)) {
        duplicates += 1;
        continue;
      }
      const result = await deps.queue.insert(item);
      queued.push(slug);
      if (result === "duplicate") duplicates += 1;
      else inserted += 1;
    }
    return finishStage(active, "REVIEW_QUEUE", now, {
      queued,
      counts: {
        ...active.counts,
        queued: active.counts.queued + inserted,
        duplicates: active.counts.duplicates + duplicates,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Weekly stage failed";
    return fail(active, now, message);
  }
}

export async function runUntilSettled(state: WeeklyState, deps: WeeklyDeps): Promise<WeeklyState> {
  let current = state;
  for (let guard = 0; guard < WEEKLY_STAGES.length + 1; guard += 1) {
    if (current.status === "succeeded" && current.stage === "DONE") return current;
    if (current.status !== "running") current = { ...current, status: "running" };
    current = await advance(current, deps);
    if (current.status === "failed" || current.pendingDrafts?.length) return current;
    if (current.status === "succeeded" && current.stage === "DONE") return current;
  }
  return current;
}
