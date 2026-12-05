import type { EditorialWorkspaceItem } from "@/src/lib/admin/editorial-workspace";
import { findingSeverities } from "@/scripts/atlas-weekly/editorial-findings";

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
            {findingSeverities.map((severity) => {
              const findings = item.findings?.filter((finding) => finding.severity === severity);
              return findings?.length ? (
                <div key={severity} className="mt-4 break-words">
                  <h4 className="font-semibold">{severity}</h4>
                  <ul className="ml-5 list-disc text-sm">
                    {findings.map((finding, index) => (
                      <li key={index}>
                        {finding.action}
                        {finding.severity === "CRITICAL" ? (
                          <>
                            <blockquote className="my-1 border-l pl-2">{finding.passage}</blockquote>
                            <p>{finding.reason}</p>
                            {finding.match ? (
                              <dl className="my-2">
                                <dt>出典</dt><dd>{finding.match.source}</dd>
                                <dt>一致した出典の本文</dt><dd>{finding.match.sourcePassage}</dd>
                                <dt>類似度</dt><dd>{finding.match.metric} · {Number(finding.match.value.toFixed(3))}
                                  {finding.match.threshold === undefined ? "" : ` / 基準 ${finding.match.threshold}`}</dd>
                              </dl>
                            ) : null}
                          </>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null;
            })}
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
