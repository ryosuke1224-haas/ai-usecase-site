import { z } from "zod";
import type { CursorLaunch } from "../atlas-agent/cursor-cli";

export type EditorialRole = "planner" | "researcher" | "writer" | "reviewer";
type Provider = "codex" | "cursor";
const modelName = z.string().trim().min(1).max(120).regex(/^[a-z0-9][a-z0-9 ._:-]*$/i);
const effort = z.enum(["minimal", "low", "medium", "high", "xhigh", "max", "ultra"]);

export function editorialAgentSettings(provider: Provider, role: EditorialRole, env: Partial<NodeJS.ProcessEnv> = process.env) {
  const prefix = `ATLAS_${provider.toUpperCase()}_${role.toUpperCase()}`;
  const defaultWriter = provider === "codex" && role === "writer";
  return {
    model: modelName.optional().parse(env[`${prefix}_MODEL`] ?? (defaultWriter ? "gpt-6.2-sol" : undefined)),
    reasoningEffort: provider === "codex"
      ? effort.optional().parse(env[`${prefix}_REASONING_EFFORT`] ?? (defaultWriter ? "low" : undefined))
      : undefined,
  };
}

type Settings = ReturnType<typeof editorialAgentSettings>;
export type AgentTelemetry = {
  provider: Provider;
  role: EditorialRole;
  requested: Settings;
  effective?: Settings;
  durationMs: number;
  exitStatus?: number | null;
  usage?: Record<string, number>;
  context?: {
    promptBytes: number;
    suppliedFileBytes: number;
    webSearches?: number;
  };
};
export type RecordAgentCall = (call: AgentTelemetry) => void;

export function withCursorModel(launch: CursorLaunch | null, settings: Settings): CursorLaunch | null {
  if (!launch || !settings.model) return launch;
  const args = [...launch.args];
  args.splice(args.indexOf("-p") + 1, 0, "--model", settings.model);
  return { ...launch, args };
}

const eventSchema = z.object({
  type: z.string(),
  model: modelName.optional(),
  reasoning_effort: effort.optional(),
  item: z.object({ type: z.string(), text: z.string().optional() }).optional(),
  usage: z.object({
    input_tokens: z.number().int().nonnegative().optional(),
    cached_input_tokens: z.number().int().nonnegative().optional(),
    cache_write_input_tokens: z.number().int().nonnegative().optional(),
    output_tokens: z.number().int().nonnegative().optional(),
    reasoning_output_tokens: z.number().int().nonnegative().optional(),
  }).optional(),
});

export function codexResult(stdout: string) {
  const events = stdout.split("\n").flatMap((line) => {
    try {
      const parsed = eventSchema.safeParse(JSON.parse(line));
      return parsed.success ? [parsed.data] : [];
    } catch { return []; }
  });
  const session = events.find((event) => event.type === "thread.started");
  const completed = events.findLast((event) => event.type === "turn.completed");
  const model = completed?.model ?? session?.model;
  const reasoningEffort = completed?.reasoning_effort ?? session?.reasoning_effort;
  const webSearches = events.filter((event) => event.type === "item.completed" && event.item?.type === "web_search").length;
  return {
    answer: events.findLast((event) => event.type === "item.completed" && event.item?.type === "agent_message")?.item?.text,
    searched: webSearches > 0,
    webSearches,
    effective: model || reasoningEffort ? { model, reasoningEffort } : undefined,
    usage: completed?.usage,
  };
}
