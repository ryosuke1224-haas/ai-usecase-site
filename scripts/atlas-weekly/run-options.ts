import type { ArticleLanguageMode } from "../../src/lib/blog/locale";
import fs from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";

// Also pinned by the existing Atlas private-preview setup.
const productionHost = "hrxqgjdatkywmcybsbgv.supabase.co";

export function weeklyRunOptions(args: readonly string[]) {
  const dryRun = args.includes("--dry-run");
  const staging = args.includes("--staging-smoke");
  const authorize = args.includes("--allow-staging-writes");
  const checkStaging = args.includes("--check-staging");
  if (checkStaging && args.length !== 1) throw new Error("--check-staging must be used by itself.");
  function value(flag: string) {
    const index = args.indexOf(flag);
    if (index < 0) return undefined;
    if (!args[index + 1] || args[index + 1].startsWith("--") || args.lastIndexOf(flag) !== index) {
      throw new Error(`Supply exactly one value for ${flag}.`);
    }
    return args[index + 1];
  }
  function cap(flag: string, ceiling?: number) {
    const input = value(flag);
    if (input === undefined) return ceiling;
    const n = Number(input);
    if (!/^\d+$/.test(input) || !Number.isSafeInteger(n) || n < 1 || (ceiling !== undefined && n > ceiling)) {
      throw new Error(`Invalid limit for ${flag}${ceiling ? ` (maximum ${ceiling})` : ""}.`);
    }
    return n;
  }
  const language = value("--language") ?? "both";
  if (language !== "ja" && language !== "en" && language !== "both") throw new Error("Use --language ja, en, or both.");
  const edition = value("--edition");
  if ((staging && (dryRun || !authorize || edition !== undefined)) || (!staging && authorize)) {
    throw new Error("Staging smoke requires --allow-staging-writes, a fresh edition, and its own run mode.");
  }
  const switches = new Set(["--dry-run", "--rerun", "--staging-smoke", "--allow-staging-writes", "--check-staging"]);
  const valued = new Set(["--language", "--edition", "--max-candidates", "--max-model-launches"]);
  for (let i = 0; i < args.length; i++) {
    if (valued.has(args[i])) i++;
    else if (!switches.has(args[i])) throw new Error("Unrecognized Atlas Weekly option.");
  }
  return {
    language: language as ArticleLanguageMode, dryRun, staging, checkStaging, edition, rerun: staging || args.includes("--rerun"),
    maxCandidates: cap("--max-candidates", staging ? 2 : undefined),
    maxModelLaunches: cap("--max-model-launches", staging ? 10 : undefined),
  };
}

export type DatabaseTarget = Readonly<{ url: string; key: string; staging?: true }>;

export function stagingDatabaseTarget(root: string, env: Partial<NodeJS.ProcessEnv> = process.env): DatabaseTarget {
  const ref = env.ATLAS_STAGING_PROJECT_REF?.trim();
  if (!ref || !/^[a-z0-9]{20}$/.test(ref)) throw new Error("Set the owner-verified ATLAS_STAGING_PROJECT_REF.");
  const host = `${ref}.supabase.co`;
  const productionUrl = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (host === productionHost || (productionUrl && URL.canParse(productionUrl) &&
      new URL(productionUrl).hostname === host)) {
    throw new Error("The staging project must be distinct from the configured normal database target.");
  }
  const file = path.join(root, ".env.atlas-staging.local");
  let config: ReturnType<typeof parseEnv>;
  try {
    config = parseEnv(fs.readFileSync(file, "utf8"));
  } catch {
    throw new Error("The dedicated .env.atlas-staging.local file is missing or unreadable.");
  }
  const url = config.ATLAS_STAGING_SUPABASE_URL;
  const key = config.ATLAS_STAGING_SERVICE_ROLE_KEY ?? "";
  if (url !== `https://${host}` && url !== `https://${host}/`) {
    throw new Error("The dedicated staging file does not match the owner-verified project URL.");
  }
  if (env.SUPABASE_SERVICE_ROLE_KEY && key === env.SUPABASE_SERVICE_ROLE_KEY.trim()) {
    throw new Error("The staging and normal service credentials must be distinct.");
  }
  if (!/^sb_secret_[\w-]{20,}$/.test(key)) {
    try {
      if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(key)) throw new Error();
      const jwt = JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString("utf8"));
      if (jwt.ref !== ref || jwt.role !== "service_role") throw new Error();
    } catch {
      throw new Error("Supply a staging secret key or a staging service-role JWT in the dedicated file.");
    }
  }
  return { url: `https://${host}`, key, staging: true };
}
