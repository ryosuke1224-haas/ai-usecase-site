import { z } from "zod";
import { leaksEditorialCalibration, sensitiveEditorialText } from "../../../scripts/atlas-weekly/editorial-safety";

export const editorialWorkspaceSchema = z.object({
  locale: z.enum(["ja", "en"]).optional(),
  translationGroup: z.string().uuid().optional(),
  slug: z.string().max(100).regex(/^[a-z0-9-]+$/),
  title: z.string().max(500),
  status: z.enum(["READY_FOR_REVIEW", "NEEDS_CHANGES", "RESEARCH_BLOCKED"]),
  draft: z.string().max(40_000).optional(),
  score: z.number().int().min(0).max(100).optional(),
  feedback: z.array(z.string().max(1500)).max(24).optional(),
  qa: z.array(z.string().max(1500)).max(20).optional(),
  research: z.array(z.string().max(1500)).max(30).optional(),
  revisions: z.array(z.string().max(1500)).max(12).optional(),
  opportunity: z.object({ problem: z.string().max(400), idea: z.string().max(600) }).optional(),
});

export type EditorialWorkspaceItem = z.infer<typeof editorialWorkspaceSchema>;

export function safeEditorialWorkspace(input: unknown): EditorialWorkspaceItem[] {
  if (!Array.isArray(input)) return [];
  return input.slice(0, 12).flatMap((entry) => {
    const row = editorialWorkspaceSchema.safeParse(entry);
    if (!row.success) return [];
    const { title, draft, feedback, qa, research, revisions, opportunity } = row.data;
    const text = [title, draft, ...feedback ?? [], ...qa ?? [], ...research ?? [], ...revisions ?? [],
      opportunity?.problem, opportunity?.idea].join("\n");
    return sensitiveEditorialText(text) || leaksEditorialCalibration(text) ||
      /\b(?:PRIMARY_FACT|PRODUCT_DOC|SUPPORTING_EVIDENCE|COUNTERPOINT)\b/.test(text) ? [] : [row.data];
  });
}
