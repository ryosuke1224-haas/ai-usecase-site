import type { EditorialWorkspaceItem } from "@/src/lib/admin/editorial-workspace";

export function EditorialWorkspace({ items }: { items: readonly EditorialWorkspaceItem[] }) {
  if (!items.length) return null;
  return (
    <section className="mt-10" aria-labelledby="editorial-workspace-heading">
      <h3 id="editorial-workspace-heading" className="text-lg font-semibold">編集ワークスペース</h3>
      <div className="mt-4 grid gap-3">
        {items.map((item) => (
          <details key={item.slug} className="rounded-xl border border-border bg-card p-4">
            <summary className="cursor-pointer">
              {item.title} · {item.status}{item.score === undefined ? "" : ` · ${item.score}/100`}
            </summary>
            {item.draft ? <pre className="mt-4 whitespace-pre-wrap break-words font-sans text-sm">{item.draft}</pre> : null}
            {([
              ["講評", item.feedback], ["品質チェック", item.qa], ["出典の確認", item.research],
              ["修正案", item.revisions], ["Blueprint案", item.opportunity ? [item.opportunity.problem, item.opportunity.idea] : undefined],
            ] as const).map(([title, lines]) => lines?.length ? (
              <div key={title} className="mt-4">
                <h4 className="font-semibold">{title}</h4>
                <ul className="ml-5 list-disc text-sm">{lines.map((line, index) => <li key={index}>{line}</li>)}</ul>
              </div>
            ) : null)}
          </details>
        ))}
      </div>
    </section>
  );
}
