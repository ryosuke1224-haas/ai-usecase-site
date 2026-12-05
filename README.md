# AI Use Case Atlas

A structured SMB AI workflow knowledge base built with [Next.js](https://nextjs.org). Public pages read validated JSON from `content/published/` only.

## Getting Started

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Validate content before building:

```bash
npm run validate:content
npm run build
```

## Content layout

```
content/
  published/          # Live site content (one JSON file per item)
    use-cases/
    apis/
    data-sources/
    workflow-ideas/
  suggestions/        # Draft LLM output — never rendered by the site
    use-cases/
    apis/
    data-sources/
    workflow-ideas/
  sources/
    sources.json      # Registry of external docs for future research
```

Schemas and validation live in `src/content/schemas.ts` (Zod).

## Content Growth Pipeline

### Published vs suggestions

| Location | Purpose | Rendered on site? |
|----------|---------|-------------------|
| `content/published/` | Reviewed, approved content | Yes |
| `content/suggestions/` | Draft AI-generated JSON awaiting review | **No** |

The Next.js app loads **only** from `content/published/`. Files in `content/suggestions/` are ignored at runtime so draft content cannot leak to production.

### Adding new content manually

1. Create a JSON file matching the Zod schema in `src/content/schemas.ts`.
2. Filename must match the item `slug` (e.g. `my-use-case.json` → `"slug": "my-use-case"`).
3. Run `npm run validate:content`.
4. Commit the file under `content/published/`.

### Reviewing AI-generated drafts

When LLM automation is enabled (not yet active):

1. `npm run research:sources` — checks registered sources in `content/sources/sources.json`.
2. `npm run generate:suggestion` — writes draft JSON to `content/suggestions/` with `_meta.reviewRequired: true`.
3. A human editor reviews the draft for accuracy, SMB relevance, and schema compliance.
4. After approval, move or copy the inner `suggestion` object to `content/published/{type}/{slug}.json`.
5. Run `npm run validate:content` and deploy.

**Never** point the site loader at `content/suggestions/`. **Never** auto-publish from CI without human review.

### Future Claude API automation

`scripts/generate-suggestion.ts` is a placeholder for:

- Loading context from `content/sources/sources.json` and existing published items
- Calling the Claude API with structured-output prompts aligned to Zod schemas
- Writing results to `content/suggestions/` only, with metadata (`generatedAt`, `model`, `sourceIds`)

No API key or live generation is wired yet.

### Future GitHub Actions automation

A planned workflow:

1. Scheduled `research:sources` job detects doc/template changes.
2. `generate:suggestion` job creates draft PRs adding files under `content/suggestions/`.
3. Maintainers review PRs, edit drafts, then move approved JSON to `content/published/`.
4. `validate:content` runs in CI on every PR touching `content/`.

### Why human review is required

AI-generated workflow blueprints can contain incorrect API scopes, outdated tool names, or unsafe automation advice. Publishing without review risks misleading SMB operators. The suggestions layer exists so generation can scale while publication stays deliberate.

## Scripts

| Command | Description |
|---------|-------------|
| `npm run validate:content` | Validate all published JSON and `sources.json` |
| `npm run generate:suggestion` | Placeholder — writes example draft to `content/suggestions/` |
| `npm run research:sources` | Placeholder — lists registered research sources |

## Atlas Weekly writer

On Windows, `Run Atlas Weekly.bat` delegates to [the repository launcher](scripts/atlas-weekly/run-weekly.bat). Choose Normal weekly run, Explicit rerun, Dry run, Staging smoke test, Open Admin Dashboard, or Exit. For a run, the next menu selects the writer and checks its executable. Normal mode reuses a completed edition, and explicit rerun requests a new one. Dry run creates a separate local edition without Supabase reads or writes. Its menu choice and staging smoke both cap the run at two candidates and ten model launches by default. The Admin Dashboard opens only when selected.

A launch slot is reserved before each child CLI attempt, including spawn failures, timeouts, and retries initiated by the workflow. Search, planning, writing, review, and revisions share the same cap. The edition's `model-launches.jsonl` records reservations. The CLI's internal tool continuations and service requests are not separate child launches. Use `--max-candidates` and `--max-model-launches` to set process limits. Staging can lower its limits.

Bounded runs reserve one slot for planning and give the selected topics equal shares of the remaining slots. A ten-slot run with two topics gives each topic four slots. Before starting research or evidence recovery, reserve enough capacity for the next draft and independent review. Stop revising when the same deterministic failure repeats or the remaining budget cannot cover both calls. An unused slot is preferable to leaving another topic without a first draft.

### Isolated staging setup

1. In the Supabase dashboard, verify that the separate Free project is named `atlas-staging` and record its project ref. Set `ATLAS_STAGING_PROJECT_REF` in the session or user environment that starts the runner. Keep it independent of the credential file.
2. Create the ignored `.env.atlas-staging.local` at the repository root. Set `ATLAS_STAGING_SUPABASE_URL=https://<verified-ref>.supabase.co` and `ATLAS_STAGING_SERVICE_ROLE_KEY` to that project's secret or service-role key. Supply only staging credentials. An opaque Supabase secret cannot be tied to its project offline, so obtain it from the verified project's dashboard. The preflight rejects the known production host, a URL that differs from the pinned ref, and legacy service-role JWTs for a different project.
3. Run the config-only preflight. It checks the target without making a database request.

   ```powershell
   npm.cmd run atlas:weekly -- --check-staging
   ```

Once the owner authorizes staging access and writes, use a Supabase CLI v3 session with access to staging. Run `supabase --version` first. Keep the project ref explicit in each migration command. Inspect the migration list and dry-run output for the correct target before applying. The migration commands deliberately stop if the local configuration fails verification.

```powershell
npm.cmd run atlas:weekly -- --check-staging
if ($LASTEXITCODE -ne 0) { throw "Staging preflight failed" }
supabase migration list "--remote=$env:ATLAS_STAGING_PROJECT_REF"
supabase db push "--remote=$env:ATLAS_STAGING_PROJECT_REF" --dry-run
# After verifying the printed target and receiving write authorization:
supabase db push "--remote=$env:ATLAS_STAGING_PROJECT_REF"
supabase migration list "--remote=$env:ATLAS_STAGING_PROJECT_REF"
```

For Admin validation, run the app in a separate staging-only checkout or terminal using the verified staging URL as `NEXT_PUBLIC_SUPABASE_URL`, its publishable and service-role keys, and a staging `ATLAS_ADMIN_EMAILS` allowlist. Use synthetic records to check the queue, workspace, access controls, and separate publish confirmation. Once a live staging smoke is authorized, choose it in the launcher or run:

```powershell
$env:ATLAS_WRITER = "codex"
npm.cmd run atlas:weekly -- --staging-smoke --allow-staging-writes
```

Staging smoke uses staging-only queue and history adapters and saves local artifacts under `test-results/atlas-weekly-staging/`. The normal runner credentials and local edition history are separate.

Run these from the isolated clone in PowerShell. Dry runs use a separate edition key ending in `-dry` (or `-dry-rN` for a rerun). They fetch public research feeds and use local state and QA without contacting Supabase, including for run history. The Cursor and Codex commands each start a fresh dry-run edition.

```powershell
$env:ATLAS_WRITER = 'none'
npm.cmd run atlas:weekly -- --dry-run

$env:ATLAS_WRITER = 'cursor'
npm.cmd run atlas:weekly -- --dry-run --rerun

$env:ATLAS_WRITER = 'codex'
npm.cmd run atlas:weekly -- --dry-run --rerun
```

`none` is the default. It saves research packages and pauses until each candidate has a manual draft or rejection. Write `<id>.md` and `<id>.json` in the edition's `drafts/` directory using the contract in the package's `instructions.md`. Repeat the first command to validate those files. Use `--edition <edition>` with `--dry-run` to resume a specific dry-run edition. Set `ATLAS_WRITER` to the writer you intend to use for any missing drafts. Existing artifacts are reused.

Each package lives at `atlas-memory/weekly/<edition>/research/<id>/`. It contains a research brief, primary and directly relevant supporting evidence, and instructions. Feed and documentation excerpts are attributed to their publishers. Dates and quantitative claims are tied to the supplied evidence.

Cursor requires an authenticated `agent` CLI on PATH. Codex requires a recent `codex` CLI on PATH with a local ChatGPT login. Both run in a read-only mode from the candidate directory with a five-minute timeout. Atlas Weekly reads the three research files and sends their contents to Codex over stdin so its sandbox does not need filesystem tools. The adapter captures each writer’s response and writes the validated Markdown and metadata into `drafts/`. Writer failure stops the edition without switching providers. A writer rejection stays local as a failed QA decision.

With Codex or Cursor selected, the editor receives the editable policy and a bounded pool of feed items, evergreen ideas, and sanitized field-note excerpts. It selects up to four topics, chooses their article types, and proposes the reader value, question, and public search queries. It can select fewer topics or skip news entirely. The writer chooses the angle and structure. News uses `ai-news`, practical tips and enterprise strategy use `practical-ai`, and field notes use `technical`. Manual writer mode retains the existing local selection path.

Research uses Codex live search or Cursor Ask when web search is available, with a 90-second deadline per topic. The agent evaluates evidence against the editorial question. Atlas independently fetches up to three proposed pages from approved public hosts without redirects and requires the cited passages to be present. Packages record queries, excerpts, attribution, source roles, and research limitations. Feed-led topics without verified additional evidence are deferred, and the draft may cite verified evidence without citing the original seed. Curated documentation remains usable for evergreen tips. Note-led topics stay out of public search.

Atlas discovers Markdown notes with editorial metadata in `atlas-memory/field-notes/`. The writer receives only the curated public evidence and lesson. Pending notes can be previewed in dry runs. Approved, publication-eligible notes can produce sanitized articles for the Review Queue and newsletter after QA. A human still approves publication.

External writers and reviewers use the [editorial reference bundle](atlas-memory/reference/editorial-articles/README.md) for calibration and the research package for factual evidence. Keep the reference bundle alongside the source checkout on the Weekly runner. The reviewer sees the current draft and its evidence without previous scores for that draft.

Drafts scoring 80 or higher with passing deterministic QA, verified sources, and no unresolved material evidence issues are eligible for human review. `ATLAS_EDITORIAL_TARGET` still defaults to 95 and marks excellence. Drafts scoring 70–79 go through bounded improvement. Below 70, the reviewer can request a better angle or verified research, or the run sets the draft aside. `ATLAS_EDITORIAL_ROUNDS` caps rounds per topic (default 4, maximum 8). Repeated drafts, stalled scores, and weak topics can stop earlier. Only eligible agent versions reach the normal drafts directory. Manual drafts still need a completed editorial review before entering the Review Queue or newsletter. Human approval and publication are separate actions.

For role-specific model settings use `ATLAS_CODEX_<ROLE>_MODEL` and `ATLAS_CODEX_<ROLE>_REASONING_EFFORT`, with `ROLE` set to `PLANNER`, `RESEARCHER`, `WRITER`, or `REVIEWER`. The Codex writer defaults to `gpt-6.2-sol` and `low`. Unset Codex settings for other roles use CLI defaults. Cursor accepts `ATLAS_CURSOR_<ROLE>_MODEL` with a supported model or reasoning variant name, and otherwise keeps the CLI default. Each edition records requested settings, elapsed time, and any CLI-reported effective settings and token counts in its local `agent-calls.jsonl`. Cursor text output does not expose token counts.

Edition history, revisions, and verified additional research stay local under `editorial-reviews/`. Optional new Blueprint ideas are stored in private draft metadata there. Existing product recommendations and implementation links are optional and use the catalog supplied in the article brief.

The Admin Review page includes a read-only editorial workspace. Safe weekly records show the draft, score, evidence and QA failures, reviewer notes, revision suggestions, and any internal Blueprint idea. Records marked `NEEDS_CHANGES` or `RESEARCH_BLOCKED` never enter the article approval and publish workflow. The service-role-only weekly run table stores the workspace projection. Raw model responses and privacy-flagged records stay local.

For unsourced fictional numbers, use the `## 架空の試算` section and the labeled assumption and calculation rows documented in the research package. Calculations use declared operands and exact arithmetic. Factual quantities in the surrounding text still need cited evidence.

The Gemini smoke test saved zero verified supporting pages and a generic rejection, with no raw search candidates available for exact historical diagnosis. A public follow-up found the announcement links directly to AI Studio documentation and confirmed that the older Google developer documentation URL for the Interactions overview issues a 301 to AI Studio. The former verifier disallowed that host and rejected redirects. Weekly verification now permits the approved documentation subtree and validates each same-publisher redirect and final verbatim excerpt. Candidate-specific failure reasons are recorded. An empty evidence package allows one search for the proposed alternative angle before the topic is deferred.

Outside dry run, only QA-passing items can be inserted as `READY_FOR_REVIEW`. Existing queue sources and titles, including rejected ones, are checked for duplicates. Reviewers should check the brief's editorial questions against the full draft, including the originality of the analysis and the strength of its evidence. Approval and publishing are separate human actions in the admin console.

## Deploy on Vercel

Standard Next.js deployment. Ensure `npm run build` (which runs validation) passes in CI.

### Bilingual editorial editions

Weekly defaults to both languages. Use `--language ja`, `--language en`, or
`--language both` with the normal Weekly options. Both editions share the topic
and verified evidence. Each needs a writer and an independent reviewer. A capped
bilingual run reserves five launches per topic plus one planner launch, so a
10-launch smoke run can fully evaluate one topic in both languages.

In Admin Review, Article editions groups the Japanese and English records and
keeps approval and publication separate for each. Create a missing draft from
its eligible sibling. For a Weekly article with a retained local evidence
package, fill or rework that draft using:

```powershell
npm.cmd run atlas:edition -- --staging 2026-W49 <draft-id>
```

The command uses two launches and accepts only an existing DRAFT with a matching
eligible sibling and verified research in the saved week. It preserves concurrent
edits and queues the result only after validation. Use `--production` only after
rollout approval. Legacy articles without retained evidence can have manual
translation drafts, but those need a separate evidence and review workflow before
they can enter the queue.

The existing newsletter has one subscriber row per email, Japanese-only signup
sources, and one manually reviewed issue per slug. For bilingual newsletter
support, add a subscriber language preference with Japanese as the legacy
default, keep email identity and unsubscribe status shared, and create
independently reviewed issues keyed by week and locale. Include only matching
published articles in an issue intended for distribution. This release preserves
the Japanese draft path and adds no English signup, scheduling, or email delivery.

#### Production rollout and rollback

1. Obtain release approval for the exact commit and a separate decision on article publication. Record the current deploy SHA, Weekly runner revision, database migration history, and article counts and statuses. Confirm a usable database backup and rehearse the release from a pre-migration schema. The feature branch has automatic deployments disabled.
2. Pause editorial writes. Confirm the production target independently, confirm the article and editorial-note migrations are already present, and inspect the migration dry run for unrelated changes. Apply only `20261204000000_article_editions.sql` in the approved window. Verify legacy Japanese rows retain their slugs, bodies, publication timestamps and statuses. Check the locale/slug and translation-group constraints and the service-role-only approval functions.
3. Deploy the approved app build after the schema is ready. Smoke-test Japanese and English indexes and details, locale alternates, sitemap exclusion of drafts, anonymous Admin denial, signed-in review and separate publish controls, and existing checkout and entitlement behavior using the authorized test environment. Switch the Weekly runner after these checks. Keep staging drafts in staging until there is explicit approval to transfer them into the production review queue.
4. For a failed migration, stop the rollout and confirm the transaction left the previous schema intact. If the app fails after migration and no English edition is public, pause the runner and restore the previous app release while retaining the migrated schema and drafts. After English content is public, use a tested locale-aware rollback build or roll forward. The old app queries by slug alone. Avoid restoring global slug uniqueness or dropping locale data while bilingual rows exist.

Editorial call logs record application prompt bytes, assignment file bytes, observable web search counts, and provider-reported token usage. Prompt bytes measure the application payload. Provider input can also include runtime instructions, cached context, and tool results.

### On-demand editorial desk

Open **On-demand articles** in the Desktop Runner, or use:

```powershell
npm.cmd run atlas:editorial -- topic "What is an API?" --language=both
npm.cmd run atlas:editorial -- urls "API tool calls" https://developers.openai.com/api/docs/guides/agents-api/tools/functions
npm.cmd run atlas:editorial -- bulk topics.txt --language=en
npm.cmd run atlas:editorial -- import draft.md --source-language=ja
npm.cmd run atlas:editorial -- revise draft.md --source-language=en --language=both
npm.cmd run atlas:editorial -- collection
```

Each example prepares private DRAFT artifacts without model launches. When
authorized, add `--run` for local generation or `--stage` to queue qualifying
editions on the verified staging project. Set `ATLAS_WRITER` to `codex` or
`cursor` and choose a launch cap with `--max-model-launches=N`. A bilingual
topic reserves five launches, so the whole collection requires a cap of at
least 20. URL mode uses one to three pages from the existing publisher
allowlist and blocks the whole topic if any requested page fails verification.
Import and revision use a local Markdown export and create a new review
candidate. They do not overwrite a stored draft.

For staged missing-language work, create the companion DRAFT in Admin and
provide its ID and the research edition to the Desktop Runner. For an
on-demand source, supply the printed artifacts folder as well. Keep the
existing Weekly runner pinned until deployment of the bilingual release.
