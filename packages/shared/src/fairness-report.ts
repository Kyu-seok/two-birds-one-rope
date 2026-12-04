import { FAILURES, type CheckResult, type Tally } from "./fairness-types.ts";

/** The tables `npm run fairness` prints, and the cells they share. */

export const percent = (rate: number) => `${Math.round(rate * 100)}%`;

/** Lines of `rows` with each column padded to its widest cell. */
export function formatTable(rows: readonly (readonly string[])[]): string[] {
  const widths = rows[0]!.map((_, i) => Math.max(...rows.map((row) => row[i]!.length)));
  return rows.map((row) => row.map((cell, i) => cell.padEnd(widths[i]!)).join("  ").trimEnd());
}

/** The cells of a result that crossed: its Fair, Teeth, Aim, Thrust window and timing window. A check made stretch by stretch has them per stretch. */
export function resultCells(r: CheckResult): string[] {
  const w = r.thrustWindow;
  const t = r.timingWindow;
  return [
    percent(r.fair.rate),
    r.teeth ? `${percent(r.teeth.rate)} ${r.teeth.carelessness}` : "none",
    r.stretches ? "" : (r.plan?.moves[0]?.thrust.toFixed(2) ?? ""),
    r.stretches ? "by stretch" : w ? `${w.from.toFixed(2)}–${w.to.toFixed(2)}, ${w.db.toFixed(1)} dB` : "no hops",
    t === null ? "by stretch" : t === Infinity ? "any" : `up to ${t.toFixed(1)} s late`,
  ];
}

/** The way tries failed most often, and how many of them did. */
export function commonFailure(tally: Tally): string {
  const failed = FAILURES.filter((f) => tally.failures[f] > 0).sort((a, b) => tally.failures[b] - tally.failures[a]);
  return failed[0] ? `${failed[0]} (${tally.failures[failed[0]]} of ${tally.tries})` : "none";
}

/** How tries went wrong most often; for a check made stretch by stretch, in the stretch crossed least. */
function failureCell(r: CheckResult): string {
  if (!r.stretches) return commonFailure(r.fair);
  const weakest = r.stretches.reduce((a, b) => (b.fair.rate < a.fair.rate ? b : a));
  return `${weakest.name}: ${commonFailure(weakest.fair)}`;
}

/** A table of results, one row per Piece, for `npm run fairness`. */
export function fairnessReport(results: readonly CheckResult[]): string {
  const rows = [["Piece", "Tier", "Fair", "Teeth", "Aim", "Thrust window", "Timing window", "Most common failure"]];
  for (const r of results) rows.push(r.plan ? [r.name, r.tier, ...resultCells(r), failureCell(r)] : [r.name, r.tier, "no plan crosses it", "", "", "", "", ""]);
  return formatTable(rows).join("\n");
}
