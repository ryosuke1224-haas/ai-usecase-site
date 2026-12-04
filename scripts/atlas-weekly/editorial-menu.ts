import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { stdin, stdout } from "node:process";

async function main() {
  const prompt = createInterface({ input: stdin, output: stdout });
  const ask = (question: string) => prompt.question(question).then((answer) => answer.trim());
  let command = "on-demand";
  const args: string[] = [];
  const env = { ...process.env };
  try {
    const modes = ["", "topic", "urls", "bulk", "import", "revise", "collection", "missing"] as const;
    console.log("1. Single topic\n2. Public URLs\n3. Topic list\n4. Import Markdown\n5. Revise Markdown draft\n6. Starter collection\n7. Missing language edition\n0. Back");
    const mode = modes[Number(await ask("Select a mode: "))];
    if (!mode) return;
    if (mode === "missing") {
      if (await ask("Run the budgeted missing-edition job on staging? Type YES: ") !== "YES") return;
      command = "complete-edition";
      args.push("--staging", await ask("Research edition: "), await ask("Admin draft ID: "));
      const artifacts = await ask("On-demand artifacts folder (blank for Weekly staging): ");
      if (artifacts) args.push(artifacts);
    } else {
      args.push(mode);
      if (mode === "topic" || mode === "urls") args.push(await ask("Topic: "));
      if (mode === "urls") args.push(...(await ask("Public URLs, separated by spaces: ")).split(/\s+/));
      if (mode === "bulk" || mode === "import" || mode === "revise") args.push(await ask("Path to the source file: "));
      const language = (await ask("Output language [ja/en/both, default both]: ")) || "both";
      args.push("--language=" + language);
      if (mode === "import" || mode === "revise") args.push("--source-language=" + ((await ask("Markdown language [ja/en, default ja]: ")) || "ja"));
      const operation = await ask("1. Prepare offline (default)  2. Generate locally  3. Generate and queue on staging: ");
      if (operation === "2" || operation === "3") {
        if (await ask("Launch editorial models now? Type YES: ") !== "YES") return;
        args.push(operation === "3" ? "--stage" : "--run");
        const cap = await ask("Model launch limit [default 10]: ");
        if (cap) args.push("--max-model-launches=" + cap);
      }
      if (operation && !["1", "2", "3"].includes(operation)) return;
    }
    if (command === "complete-edition" || args.includes("--run") || args.includes("--stage")) {
      const writer = (await ask("Writer [codex/cursor, default codex]: ")) || "codex";
      if (writer !== "codex" && writer !== "cursor") throw new Error("Select Codex or Cursor.");
      env.ATLAS_WRITER = writer;
    }
  } finally {
    prompt.close();
  }
  const require = createRequire(import.meta.url);
  const result = spawnSync(process.execPath, ["--import", pathToFileURL(require.resolve("tsx")).href, `scripts/atlas-weekly/${command}.ts`, ...args],
    { stdio: "inherit", env, windowsHide: true });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}

main().catch((error: unknown) => { console.error(error instanceof Error ? error.message : "Menu failed."); process.exitCode = 1; });
