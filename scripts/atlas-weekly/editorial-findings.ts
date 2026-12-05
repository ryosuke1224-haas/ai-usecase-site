import { z } from "zod";

export const findingSeverities = ["CRITICAL", "RECOMMENDED", "EDITORIAL"] as const;
const passage = z.string().trim().min(8).max(700);
const action = z.string().trim().min(8).max(1400);
const explanation = z.string().trim().min(8).max(500);

export const sourceMatchSchema = z.object({
  source: z.string().max(500),
  passage,
  sourcePassage: passage,
  metric: z.enum(["consecutive words", "consecutive characters", "shared token proportion"]),
  value: z.number().nonnegative(),
  threshold: z.number().nonnegative().optional(),
  reason: explanation,
});

export type SourceMatch = z.infer<typeof sourceMatchSchema>;

const criticalFinding = z.object({
  severity: z.literal("CRITICAL"),
  kind: z.enum(["research", "technical", "numerical", "citation", "privacy", "source-copying"]),
  passage,
  reason: explanation,
  action,
});

const recommendedFinding = z.object({
  severity: z.literal("RECOMMENDED"),
  kind: z.enum(["research", "technical", "numerical", "structure", "writing", "product-link"]),
  action,
});

const editorialFinding = z.object({
  severity: z.literal("EDITORIAL"),
  kind: z.enum(["structure", "writing", "originality", "curiosity", "business-value", "product-link"]),
  action,
});

export const reviewFindingSchema = z.discriminatedUnion("severity", [
  criticalFinding.extend({
    comparison: z.object({ source: z.string().max(500), sourcePassage: passage }).optional(),
  }),
  recommendedFinding,
  editorialFinding,
]);

export const editorialFindingSchema = z.discriminatedUnion("severity", [
  criticalFinding.extend({ match: sourceMatchSchema.optional() }),
  recommendedFinding,
  editorialFinding,
]);

export type EditorialFinding = z.infer<typeof editorialFindingSchema>;

export function criticalFindings(findings: readonly EditorialFinding[]) {
  return findings.filter((finding) => finding.severity === "CRITICAL");
}
