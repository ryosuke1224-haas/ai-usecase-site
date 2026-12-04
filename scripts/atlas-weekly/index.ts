import { LAUNCH_PRODUCTS } from "@/src/lib/payments/launch-catalog";
import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { COLLECTIONS_PRODUCT_SLUG } from "@/src/lib/payments/products";
import { loadAtlasLocalEnv } from "../atlas-auto/local-env";
import { WEEKLY_FEEDS } from "./feeds";
import { researchTopic } from "./live-research";
import { editorialReviewSettings } from "./editorial-review";
import { weeklyDir, writeWeeklyState } from "./files";
import type { RecordAgentCall } from "./agent-settings";
import { runUntilSettled } from "./pipeline";
import { dedupeSources, fetchFeed } from "./research";
import { knownQueueKeys, rememberRun, supabaseQueue } from "./remote";
import { resolveWeeklyRun } from "./resolve-run";
import type { SourceRecord } from "./types";
import { planEditorialTopics, selectWriter } from "./writer";
import { stagingDatabaseTarget, weeklyRunOptions } from "./run-options";
import { launchBudget, modelLaunchBudget } from "./launch-budget";

const products = [
  ...LAUNCH_PRODUCTS.map((item) => ({ slug: item.slug, name: item.name })),
  { slug: COLLECTIONS_PRODUCT_SLUG, name: "AI Collections Assistant" },
];

async function research(now: Date): Promise<{ records: SourceRecord[]; errors: string[] }> {
  const retrievedAt = now.toISOString();
  const records: SourceRecord[] = [];
  const errors: string[] = [];
  for (const feed of WEEKLY_FEEDS) {
    try {
      records.push(...await fetchFeed(feed.url, feed.publisher, retrievedAt));
    } catch {
      errors.push(`${feed.publisher} could not be read`);
    }
  }
  return { records: dedupeSources(records), errors };
}

async function main() {
  const options = weeklyRunOptions(process.argv.slice(2));
  const { dryRun, staging, rerun, edition, maxCandidates, maxModelLaunches, language } = options;
  const checkout = process.cwd();
  const target = staging || options.checkStaging ? stagingDatabaseTarget(checkout) : undefined;
  if (options.checkStaging) {
    console.log(`Staging configuration matches the pinned target ${target?.url}. No database request was made.`);
    return;
  }
  if (!dryRun && !staging) loadAtlasLocalEnv();
  const writer = selectWriter();
  if (staging && writer === "none") throw new Error("Select Codex or Cursor for a staging smoke test.");
  const now = new Date();
  const root = staging ? path.join(checkout, "test-results", "atlas-weekly-staging") : checkout;
  const resolved = resolveWeeklyRun({ root, now, rerun, dryRun, edition });
  const state = resolved.state;
  if (resolved.reusedCompleted) {
    console.log(
      `${state.weekKey} ${state.status} ${state.stage} queued ${state.counts.queued} rejected ${state.counts.qaRejected}`,
    );
    console.log("Completed week reused. Pass --rerun to generate a new edition.");
    return;
  }
  if (process.argv.includes("--language") && state.language && state.language !== language) throw new Error("Use the saved language mode or start a new edition.");
  state.language ??= state.completed.length ? "ja" : language;
  const candidateCap = state.language === "both" && maxModelLaunches !== undefined
    ? Math.min(maxCandidates ?? Infinity, Math.max(1, Math.floor((maxModelLaunches - 1) / 5))) : maxCandidates;
  if (state.language === "both" && maxModelLaunches !== undefined && maxModelLaunches < 6) {
    throw new Error("Both languages need at least six model launches for one fully reviewed topic.");
  }
  if (candidateCap !== undefined && state.selected.length > candidateCap) {
    throw new Error("The saved edition exceeds the requested candidate cap. Start a fresh edition with --rerun.");
  }
  if (!state.completed.includes("RESEARCH")) state.errors = [];
  if (resolved.rerun) {
    console.log(`Rerun of ${resolved.baseWeekKey} as ${state.weekKey}`);
  }
  const editionDir = path.join(weeklyDir(root), state.weekKey);
  const budget = modelLaunchBudget(maxModelLaunches);
  mkdirSync(editionDir, { recursive: true });
  const recordAgentCall: RecordAgentCall = (call) => {
    mkdirSync(editionDir, { recursive: true });
    appendFileSync(path.join(editionDir, "agent-calls.jsonl"), JSON.stringify({
      runId: state.runId, at: new Date().toISOString(), ...call,
    }) + "\n");
  };
  const fetched = state.completed.includes("RESEARCH")
    ? null
    : await research(now);
  if (fetched) state.errors = [...state.errors, ...fetched.errors].slice(-20);
  const known = dryRun ? { urls: [], titles: [] } : await knownQueueKeys(target);
  const finished = await launchBudget.run({
    budget,
    onReserve: (role, number, candidateId, purpose) => appendFileSync(path.join(editionDir, "model-launches.jsonl"),
      JSON.stringify({ runId: state.runId, role, number, candidateId, purpose, at: new Date().toISOString() }) + "\n"),
  }, () => runUntilSettled(state, {
    root,
    writer,
    now,
    products,
    knownUrls: known.urls,
    knownTitles: known.titles,
    dryRun,
    maxCandidates: candidateCap,
    fetchSources: async () => fetched?.records ?? state.research,
    planTopics: writer === "none" ? undefined : (pool) => planEditorialTopics(writer, root, pool, undefined, recordAgentCall),
    enrichTopic: writer === "none" ? undefined : (primary) => researchTopic({ primary, writer, cwd: root, record: recordAgentCall }),
    recordAgentCall,
    editorialReview: editorialReviewSettings(),
    queue: dryRun ? undefined : supabaseQueue(target) ?? undefined,
  }));
  writeWeeklyState(root, finished, dryRun);
  if (!dryRun) await rememberRun(finished, target).catch(() => {
    finished.errors.push("Run history table is not available yet.");
    writeWeeklyState(root, finished);
    if (staging) {
      console.error("Staging run history could not be saved.");
      process.exitCode = 1;
    }
  });
  const line = `${finished.weekKey} ${finished.status} ${finished.stage} queued ${finished.counts.queued} rejected ${finished.counts.qaRejected}`;
  console.log(line);
  console.log(`Model launches: ${budget.used}${maxModelLaunches === undefined ? "" : `/${maxModelLaunches}`}`);
  if (finished.pendingDrafts?.length && finished.status !== "failed") {
    console.log(`Waiting for manual drafts in atlas-memory/weekly/${finished.weekKey}/drafts: ${finished.pendingDrafts.join(", ")}`);
  }
  if (finished.status === "failed") {
    console.error(finished.errors.at(-1));
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Weekly run failed";
  console.error(message);
  process.exitCode = 1;
});
