import { AsyncLocalStorage } from "node:async_hooks";
import type { EditorialRole } from "./agent-settings";

export class LaunchBudgetExceeded extends Error {
  constructor(limit: number, candidate = false) {
    super(`Atlas Weekly ${candidate ? "candidate" : "model"} launch budget exhausted (${limit}).`);
  }
}

type CandidateBudget = { id: string; limit: number };

export function modelLaunchBudget(limit?: number) {
  let used = 0;
  const byCandidate = new Map<string, number>();
  return {
    limit,
    get used() { return used; },
    remaining(candidate?: CandidateBudget) {
      const global = limit === undefined ? Infinity : limit - used;
      return candidate ? Math.min(global, candidate.limit - (byCandidate.get(candidate.id) ?? 0)) : global;
    },
    reserve(candidate?: CandidateBudget) {
      if (limit !== undefined && used >= limit) throw new LaunchBudgetExceeded(limit);
      if (candidate) {
        const count = byCandidate.get(candidate.id) ?? 0;
        if (count >= candidate.limit) throw new LaunchBudgetExceeded(candidate.limit, true);
        byCandidate.set(candidate.id, count + 1);
      }
      return ++used;
    },
  };
}

export const launchBudget = new AsyncLocalStorage<{
  budget: ReturnType<typeof modelLaunchBudget>;
  candidate?: CandidateBudget;
  purpose?: string;
  onReserve?: (role: EditorialRole, number: number, candidateId?: string, purpose?: string) => void;
}>();

export function withCandidateBudget<T>(id: string, count: number, run: () => T): T {
  const context = launchBudget.getStore();
  if (!context) return run();
  const limit = context.budget.limit;
  // One slot covers planning. Equal shares protect the other topics while a candidate is revised.
  const share = limit === undefined ? Infinity : Math.floor((limit - 1) / count);
  return launchBudget.run({ ...context, candidate: { id, limit: share } }, run);
}

export function withLaunchPurpose<T>(purpose: string, run: () => T): T {
  const context = launchBudget.getStore();
  return context ? launchBudget.run({ ...context, purpose }, run) : run();
}

export function remainingModelLaunches(): number {
  const context = launchBudget.getStore();
  return context ? context.budget.remaining(context.candidate) : Infinity;
}

export function reserveModelLaunch(role: EditorialRole): void {
  const context = launchBudget.getStore();
  if (!context) return;
  const number = context.budget.reserve(context.candidate);
  context.onReserve?.(role, number, context.candidate?.id, context.purpose);
}
