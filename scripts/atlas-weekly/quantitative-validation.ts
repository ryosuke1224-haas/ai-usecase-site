import { normalizeClaim, quantitativeClaims } from "./research-depth";

const quantity = "[+-]?\\d+(?:,\\d{3})*(?:\\.\\d+)?(?:円|%|個|件)?";
const assumption = new RegExp(`^- 仮定（架空）[:：] ([^=＝:：。！？\\[\\]<>]{1,40}) [=＝] (${quantity})$`);
const calculation = new RegExp(`^- 試算[:：] (${quantity}) ([+−×÷]) (${quantity}) [=＝] (${quantity})$`);
const exampleRow = /^- (?:仮定（架空）|試算)[:：]/;

function parse(value: string) {
  const unit = /[円%個件]$/.exec(value)?.[0] ?? "";
  return { unit, number: Number(value.replace(/[,円%個件]/g, "")) };
}

function validCalculation(left: string, op: string, right: string, result: string) {
  const a = parse(left), b = parse(right), c = parse(result);
  const scalar = (unit: string) => unit === "" || unit === "%";
  const dimension = (unit: string) => unit === "%" ? "" : unit;
  const value = (item: ReturnType<typeof parse>) => item.number / (item.unit === "%" ? 100 : 1);
  let expected: number;
  let unit: string;
  if (op === "+" || op === "−") {
    if (a.unit !== b.unit) return false;
    expected = op === "+" ? value(a) + value(b) : value(a) - value(b);
    unit = a.unit;
  } else if (op === "×") {
    if (!scalar(a.unit) && !scalar(b.unit)) return false;
    expected = value(a) * value(b);
    unit = !scalar(a.unit) ? a.unit : !scalar(b.unit) ? b.unit : "";
  } else {
    if (!scalar(b.unit) && a.unit !== b.unit) return false;
    expected = value(a) / value(b);
    unit = a.unit === b.unit ? "" : dimension(a.unit);
  }
  return dimension(unit) === dimension(c.unit) && (op === "+" || op === "−" ? unit === c.unit : true)
    && Number.isFinite(expected) && Math.abs(expected - value(c)) <= 1e-9;
}

/** Only standalone renderer-compatible rows qualify. All surrounding prose stays subject to evidence checks. */
export function quantitativeFailures(prose: string, body: string, citedClaims: Iterable<string>): string[] {
  const allowed = new Set(Array.from(citedClaims, normalizeClaim));
  const factual = [prose];
  const known = new Set<string>();
  let inExample = false;
  let fenced = false;
  const errors = new Set<string>();
  for (const line of body.split(/\r?\n/)) {
    if (/^\s*(?:```|~~~)/.test(line)) fenced = !fenced;
    if (!fenced && /^#{1,6} /.test(line)) {
      inExample = line === "## 架空の試算";
      known.clear();
    }
    if (!fenced && inExample && exampleRow.test(line)) {
      const input = assumption.exec(line);
      const math = calculation.exec(line);
      if (input && !/実績|実測|公式|保証|actual|official|measured|\d/i.test(input[1]) &&
          Math.abs(parse(input[2]).number) <= 1e12) {
        known.add(normalizeClaim(input[2]));
        continue;
      }
      if (math && [math[1], math[3]].every((part) => known.has(normalizeClaim(part))) &&
          Math.abs(parse(math[4]).number) <= 1e12 && validCalculation(math[1], math[2], math[3], math[4])) {
        known.add(normalizeClaim(math[4]));
        continue;
      }
      errors.add("invalid hypothetical assumption or calculation");
    }
    factual.push(line);
  }
  if (quantitativeClaims(factual.join("\n")).some((claim) => !allowed.has(normalizeClaim(claim)))) {
    errors.add("unsupported quantitative claim");
  }
  return [...errors];
}
