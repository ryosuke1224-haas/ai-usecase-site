export const articleImplementationResources = [
  { path: "/ja/apis", title: "Atlas API Directory", scope: "Japanese directory for researching available integrations." },
  { path: "/ja/workflow-ideas", title: "Atlas Workflow Ideas", scope: "Japanese reference examples for connecting business tools." },
  { path: "/blueprints/daily-inbox-briefing/starter-kit", title: "AI Daily Inbox Briefing Starter Kit",
    scope: "Free with sign-in. English resources for preparing a recurring email and calendar briefing." },
  { path: "/playbooks/google-ads-audit", title: "Google Ads AI Audit Playbook",
    scope: "English example with exports, prompts, a sample workbook and an action log for an ads audit." },
] as const;

export function isArticleImplementationPath(path: string): boolean {
  return articleImplementationResources.some((resource) => resource.path === path);
}
