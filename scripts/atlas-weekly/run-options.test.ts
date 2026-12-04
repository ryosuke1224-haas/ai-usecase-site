import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { launchBudget, modelLaunchBudget, remainingModelLaunches, reserveModelLaunch, withCandidateBudget } from "./launch-budget";
import { advance, createRun } from "./pipeline";
import { knownQueueKeys, rememberRun } from "./remote";
import { stagingDatabaseTarget, weeklyRunOptions } from "./run-options";
import type { SourceRecord } from "./types";

test("staging requires explicit authorization and cannot raise smoke caps", () => {
  assert.throws(() => weeklyRunOptions(["--staging-smoke"]), /allow-staging-writes/);
  const staging = ["--staging-smoke", "--allow-staging-writes"];
  assert.deepEqual(weeklyRunOptions(staging), {
    language: "both", dryRun: false, staging: true, checkStaging: false, edition: undefined, rerun: true, maxCandidates: 2, maxModelLaunches: 10,
  });
  for (const extra of [["--dry-run"], ["--edition", "2026-W49"], ["--max-candidates", "3"], ["--max-model-launches", "11"]]) {
    assert.throws(() => weeklyRunOptions([...staging, ...extra]));
  }
  assert.throws(() => weeklyRunOptions(["--dryrun"]), /Unrecognized/);
  assert.equal(weeklyRunOptions(["--dry-run", "--max-model-launches", "3"]).maxModelLaunches, 3);
});

test("staging reads only its dedicated file and denies production, mismatched references, and copied credentials", (t) => {
  fs.mkdirSync("test-results", { recursive: true });
  const root = fs.mkdtempSync(path.resolve("test-results/staging-config-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const ref = "abcdefghijklmnopqrst";
  const url = `https://${ref}.supabase.co`;
  const key = "sb_secret_synthetic_staging_fixture_only";
  const env = { ATLAS_STAGING_PROJECT_REF: ref, NEXT_PUBLIC_SUPABASE_URL: "https://normal.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "synthetic-production-fixture" };
  fs.writeFileSync(path.join(root, ".env.local"), `NEXT_PUBLIC_SUPABASE_URL=${url}\nSUPABASE_SERVICE_ROLE_KEY=${key}\n`);
  assert.throws(() => stagingDatabaseTarget(root, env), /dedicated/);
  const write = (target: string, secret: string) => fs.writeFileSync(path.join(root, ".env.atlas-staging.local"),
    `ATLAS_STAGING_SUPABASE_URL=${target}\nATLAS_STAGING_SERVICE_ROLE_KEY=${secret}\n`);
  write(`${url}/redirect`, key);
  assert.throws(() => stagingDatabaseTarget(root, env), /does not match/);
  write(url, key);
  assert.deepEqual(stagingDatabaseTarget(root, env), { url, key, staging: true });
  assert.throws(() => stagingDatabaseTarget(root, { ...env, ATLAS_STAGING_PROJECT_REF: "hrxqgjdatkywmcybsbgv" }), /distinct/);
  assert.throws(() => stagingDatabaseTarget(root, { ...env, NEXT_PUBLIC_SUPABASE_URL: url }), /distinct/);
  assert.throws(() => stagingDatabaseTarget(root, { ...env, SUPABASE_SERVICE_ROLE_KEY: key }), /credentials must be distinct/);
  const jwt = (project: string) => `header.${Buffer.from(JSON.stringify({ ref: project, role: "service_role" })).toString("base64url")}.signature`;
  write(url, jwt("different-project"));
  assert.throws(() => stagingDatabaseTarget(root, env), /staging service-role JWT/);
  write(url, jwt(ref));
  assert.equal(stagingDatabaseTarget(root, env).key, jwt(ref));
});

test("one launch budget covers all roles, failures, and retry attempts", async () => {
  const budget = modelLaunchBudget(5);
  const observed: string[] = [];
  await launchBudget.run({ budget, onReserve: (role, number) => observed.push(`${number}:${role}`) }, async () => {
    const failed = async () => { reserveModelLaunch("planner"); throw new Error("spawn failed"); };
    await assert.rejects(failed(), /spawn failed/);
    await assert.rejects(failed(), /spawn failed/);
    reserveModelLaunch("researcher");
    reserveModelLaunch("writer");
    reserveModelLaunch("reviewer");
    assert.throws(() => reserveModelLaunch("writer"), /budget exhausted/);
  });
  assert.equal(budget.used, 5);
  assert.deepEqual(observed, ["1:planner", "2:planner", "3:researcher", "4:writer", "5:reviewer"]);
});

test("the pipeline caps planner results before researching any selected topic", async () => {
  const now = new Date("2026-12-03");
  const sources: SourceRecord[] = ["a", "b", "c"].map((id) => ({
    url: `https://example.test/${id}`, canonicalUrl: `https://example.test/${id}`, title: id,
    publisher: "Example", publishedAt: now.toISOString(), retrievedAt: now.toISOString(),
    summary: "Synthetic fixture", relevance: 1, implication: "Synthetic fixture",
  }));
  const state = { ...createRun(now, "budget-test"), stage: "SELECT" as const };
  const result = await advance(state, { root: "test-results/no-local-notes", now, products: [], knownUrls: [], knownTitles: [],
    maxCandidates: 2, planTopics: async () => sources });
  assert.deepEqual(result.selected, sources.slice(0, 2));
  assert.equal(result.counts.selected, 2);
});

test("a difficult topic cannot spend the second topic's share across stages", () => {
  const budget = modelLaunchBudget(10);
  launchBudget.run({ budget }, () => {
    reserveModelLaunch("planner");
    withCandidateBudget("first", 2, () => {
      reserveModelLaunch("researcher");
      reserveModelLaunch("researcher");
      assert.equal(remainingModelLaunches(), 2);
    });
    withCandidateBudget("first", 2, () => {
      reserveModelLaunch("writer");
      reserveModelLaunch("reviewer");
      assert.throws(() => reserveModelLaunch("writer"), /candidate launch budget exhausted/);
    });
    withCandidateBudget("second", 2, () => {
      assert.equal(remainingModelLaunches(), 4);
      reserveModelLaunch("researcher");
      reserveModelLaunch("writer");
      reserveModelLaunch("reviewer");
    });
  });
  assert.equal(budget.used, 8);
});

test("staging queue reads and history use the explicit target and disable redirects", async (t) => {
  const url = "https://abcdefghijklmnopqrst.supabase.co";
  const target = { url, key: "sb_secret_synthetic_staging_fixture_only", staging: true as const };
  const paths: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: Request | string | URL, init?: RequestInit) => {
    const destination = new URL(input instanceof Request ? input.url : input);
    assert.equal(destination.origin, url);
    assert.equal(init?.redirect, "error");
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    assert.equal(headers.get("apikey"), target.key);
    paths.push(destination.pathname);
    return new Response("[]", { headers: { "Content-Type": "application/json" } });
  });
  await knownQueueKeys(target);
  await rememberRun(createRun(new Date("2026-12-03"), "target-test"), target);
  assert.deepEqual(paths.sort(), ["/rest/v1/articles", "/rest/v1/atlas_weekly_runs",
    "/rest/v1/newsletter_issues", "/rest/v1/review_items"]);
});
