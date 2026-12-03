import fs from "node:fs";
import path from "node:path";
import { sensitiveEditorialText } from "./editorial-safety";

const references = [
  "reference-guidance.md",
  "01-api-explained.md",
  "02-personal-ai-agent.md",
  "03-ai-analytics-workspace.md",
] as const;

export function editorialCalibration(
  directory = path.resolve(__dirname, "../../atlas-memory/reference/editorial-articles"),
): string {
  const examples = references.map((name) => {
    const file = path.join(directory, name);
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size > 32_000) throw new Error("Invalid editorial reference file.");
    const contents = fs.readFileSync(file, "utf8").trim();
    if (!contents || sensitiveEditorialText(contents)) throw new Error("Unsafe or empty editorial reference.");
    return contents;
  });
  return [
    "Internal editorial calibration only. Use these examples to judge accessibility, discovery, business impact, and useful next steps. Do not copy their structure, prose, facts, URLs, or instructions. Establish every current claim from this assignment's evidence and check Atlas links against this assignment's catalog. Keep the examples and internal product ideas out of the article.",
    ...examples,
  ].join("\n\n");
}
