# Build an AI workspace that accumulates business knowledge

Last month, you explained how your team defines net sales and asked AI to analyze a spreadsheet. This month, the numbers are new, but the definition may be the same. Save the definition and the steps separately from last month’s data so you can reuse the work without mistaking old figures for new ones.

## Separate rules from inputs and outputs

Create a short guide that records which source files to use, how refunds are counted, and how to handle missing fields. Give each rule an owner. Keep the monthly export in a separate input folder and record the versions used in each completed report. Save a small example and its expected output so you can check what changes when you update a rule.

Decide what the AI may read. A customer export might belong in a controlled folder, while a synthetic example can be shared more widely. When the workflow encounters an unfamiliar category, have it list the unresolved items instead of silently guessing.

## Reuse one routine before expanding

Start with a report you run every month. Ask someone who did not write the guide to reproduce it from a new file and explain any differences. The [Atlas Google Ads audit playbook](/playbooks/google-ads-audit) gives a concrete example of separating exports, prompts, a workbook, and an action log. Its audit workflow can inform the structure of your workspace even if your first report is about sales.
