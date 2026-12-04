import { PIECES, type Gust, type Piece, type Span } from "./course.ts";
import { CEILING_CHECKS, checkPiece, type CheckOptions, type CheckResult, type PieceCheck } from "./fairness.ts";
import { OPENING } from "./opening.ts";
import { thresholdsFor, type Thresholds } from "./thresholds.ts";

/**
 * Sweeping one of a Piece's own settings (`npm run fairness -- "<piece>" --vary <setting>`): the
 * Piece is checked with Human Models at a range of values for it, so a value that is Fair and has
 * Teeth can be picked without playing. Only the Piece's own data is varied, never `PHYSICS`.
 */

/** One number in a Piece's data, by a name a person can type. */
export interface Setting {
  name: string;
  /** Its value in the Piece as it is. */
  value: number;
  /** How far apart the values a sweep tries are, by default. */
  step: number;
  /** A copy of `piece` with this setting at `value`. */
  set(piece: Piece, value: number): Piece;
}

const METERS = 0.1;
const SECONDS = 0.25;
const SPEED = 0.25;

/**
 * The settings of `piece`: where each gap starts and ends, a raised or sunken span's height, a
 * moving span's travel and period, how long a crumbling span holds and is gone, each ceiling's
 * height (its bare name) and ends, and each gust's push (its bare name), timing and reach.
 * A kind with more than one is numbered from 1, a ground span by its place in `ground`.
 */
export function settingsOf(piece: Piece): Setting[] {
  const settings: Setting[] = [];
  const add = (name: string, value: number, step: number, set: (piece: Piece, value: number) => Piece) => settings.push({ name, value, step, set });
  const numbered = (kind: string, i: number, count: number) => (count > 1 ? `${kind} ${i + 1}` : kind);
  const ground = (i: number, change: (span: Span, value: number) => Span) => (p: Piece, value: number): Piece => ({
    ...p,
    ground: p.ground.map((s, j) => (j === i ? change(s, value) : s)),
  });

  const gaps = piece.ground.flatMap((s, i) => {
    const next = piece.ground[i + 1];
    return next && next.from > s.to + 1e-9 ? [i] : [];
  });
  gaps.forEach((i, n) => {
    const gap = numbered("gap", n, gaps.length);
    add(`${gap}.from`, piece.ground[i]!.to, METERS, ground(i, (s, to) => ({ ...s, to })));
    add(`${gap}.to`, piece.ground[i + 1]!.from, METERS, ground(i + 1, (s, from) => ({ ...s, from })));
  });

  piece.ground.forEach((s, i) => {
    const span = `ground ${i + 1}`;
    if (s.height !== 0) add(`${span}.height`, s.height, METERS, ground(i, (s, height) => ({ ...s, height })));
    if (s.move) {
      add(`${span}.dx`, s.move.dx, METERS, ground(i, (s, dx) => ({ ...s, move: { ...s.move!, dx } })));
      add(`${span}.period`, s.move.period, SECONDS, ground(i, (s, period) => ({ ...s, move: { ...s.move!, period } })));
    }
    if (s.crumble) {
      add(`${span}.hold`, s.crumble.holdSeconds, SECONDS, ground(i, (s, holdSeconds) => ({ ...s, crumble: { ...s.crumble!, holdSeconds } })));
      add(`${span}.gone`, s.crumble.goneSeconds, SECONDS, ground(i, (s, goneSeconds) => ({ ...s, crumble: { ...s.crumble!, goneSeconds } })));
    }
  });

  piece.ceilings.forEach((c, i) => {
    const ceiling = numbered("ceiling", i, piece.ceilings.length);
    const set = (change: (c: Span, value: number) => Span) => (p: Piece, value: number): Piece => ({
      ...p,
      ceilings: p.ceilings.map((s, j) => (j === i ? change(s, value) : s)),
    });
    add(ceiling, c.height, METERS, set((c, height) => ({ ...c, height })));
    add(`${ceiling}.from`, c.from, METERS, set((c, from) => ({ ...c, from })));
    add(`${ceiling}.to`, c.to, METERS, set((c, to) => ({ ...c, to })));
  });

  const gusts = piece.gusts ?? [];
  gusts.forEach((g, i) => {
    const gust = numbered("gust", i, gusts.length);
    const set = (field: keyof Gust) => (p: Piece, value: number): Piece => ({
      ...p,
      gusts: p.gusts!.map((s, j) => (j === i ? { ...s, [field]: value } : s)),
    });
    add(gust, g.push, SPEED, set("push"));
    add(`${gust}.period`, g.period, SECONDS, set("period"));
    add(`${gust}.on`, g.on, SECONDS, set("on"));
    add(`${gust}.from`, g.from, METERS, set("from"));
    add(`${gust}.to`, g.to, METERS, set("to"));
  });
  return settings;
}

/** The Piece checked at one value of the setting, and whether it meets each threshold. */
export interface SweepRow {
  value: number;
  result: CheckResult;
  fair: boolean;
  teeth: boolean;
}

export interface Sweep {
  check: PieceCheck;
  setting: Setting;
  thresholds: Thresholds;
  rows: SweepRow[];
}

export interface SweepOptions extends CheckOptions {
  /** The values to try; by default the Piece's own value and five steps either side. */
  values?: readonly number[];
}

/**
 * Checks `check` with `settingName` at each value, as `checkPiece` does (the same seed gives the
 * same numbers). A value that would break the Piece is skipped. Throws, naming the settings there
 * are, for one the Piece doesn't have.
 */
export function sweep(check: PieceCheck, settingName: string, options: SweepOptions = {}): Sweep {
  const settings = settingsOf(check.piece);
  const setting = settings.find((s) => s.name === settingName);
  if (!setting) throw new Error(`"${check.name}" has no setting "${settingName}". Its settings: ${settings.map((s) => s.name).join(", ")}`);
  const { values = Array.from({ length: 11 }, (_, i) => round(setting.value + (i - 5) * setting.step)), ...checkOptions } = options;
  const thresholds = thresholdsFor(check.piece);
  const rows = values.flatMap((value): SweepRow[] => {
    const piece = setting.set(check.piece, value);
    if (!wellFormed(piece)) return [];
    const result = checkPiece({ ...check, piece }, checkOptions);
    return [{ value, result, ...meets(result, thresholds) }];
  });
  return { check, setting, thresholds, rows };
}

/** Whether `result` meets `thresholds`: Fair, and with Teeth unless it need not punish anything. */
function meets(result: CheckResult, thresholds: Thresholds): { fair: boolean; teeth: boolean } {
  return {
    fair: result.fair.rate >= thresholds.fair,
    teeth: thresholds.teeth === null || (result.teeth !== null && result.teeth.rate >= thresholds.teeth),
  };
}

const round = (x: number) => Math.round(x * 1000) / 1000;

/** Every span runs forwards, the ground's spans stay in order without overlapping, and timings stay positive. */
function wellFormed(piece: Piece): boolean {
  const forwards = (s: { from: number; to: number }) => s.to > s.from;
  const inOrder = piece.ground.every((s, i) => i === 0 || s.from >= piece.ground[i - 1]!.to - 1e-9);
  const timings = piece.ground.every((s) => (!s.move || s.move.period > 0) && (!s.crumble || (s.crumble.holdSeconds >= 0 && s.crumble.goneSeconds >= 0)));
  const gusts = (piece.gusts ?? []).every((g) => forwards(g) && g.period > 0 && g.on >= 0);
  return piece.ground.every(forwards) && piece.ceilings.every(forwards) && inOrder && timings && gusts;
}

/**
 * The check `npm run fairness` makes of the Piece called `name`: its own check if the report has
 * one (the Opening's roof is a stretch of the Opening), else the whole Piece. Throws, naming the
 * Pieces there are, for a name it doesn't know.
 */
export function findCheck(name: string): PieceCheck {
  const own = CEILING_CHECKS.find((c) => c.name === name);
  if (own) return own;
  const piece = [OPENING, ...PIECES].find((p) => p.name === name);
  if (piece) return { name, piece };
  const names = [...new Set([...CEILING_CHECKS.map((c) => c.name), OPENING.name, ...PIECES.map((p) => p.name)])];
  throw new Error(`No Piece called "${name}". The Pieces: ${names.join(", ")}`);
}

/** A table of a sweep, one row per value, for `npm run fairness -- "<piece>" --vary <setting>`. */
export function sweepReport({ check, setting, thresholds, rows }: Sweep): string {
  const percent = (x: number) => `${Math.round(x * 100)}%`;
  const teethNeeded = thresholds.teeth === null ? "no Teeth needed" : `Teeth at least ${percent(thresholds.teeth)}`;
  const heading = `${check.name} (${check.piece.tier}), varying ${setting.name}: Fair at least ${percent(thresholds.fair)}, ${teethNeeded}.`;
  const table = [[setting.name, "Fair", "Teeth", "Aim", "Thrust window", "Passes both"]];
  for (const { value, result, fair, teeth } of rows) {
    const shown = value.toFixed(2) + (Math.abs(value - setting.value) < 1e-9 ? " (now)" : "");
    const verdict = fair && teeth ? "YES" : `no: ${[!fair && "not Fair", !teeth && "no Teeth"].filter(Boolean).join(", ")}`;
    if (!result.plan || !result.thrustWindow) {
      table.push([shown, "no plan crosses it", "", "", "", verdict]);
      continue;
    }
    const w = result.thrustWindow;
    table.push([
      shown,
      percent(result.fair.rate),
      result.teeth ? `${percent(result.teeth.rate)} ${result.teeth.carelessness}` : "none",
      result.plan.moves[0]?.thrust.toFixed(2) ?? "",
      `${w.from.toFixed(2)}–${w.to.toFixed(2)}, ${w.db.toFixed(1)} dB`,
      verdict,
    ]);
  }
  const widths = table[0]!.map((_, i) => Math.max(...table.map((row) => row[i]!.length)));
  return [heading, "", ...table.map((row) => row.map((cell, i) => cell.padEnd(widths[i]!)).join("  ").trimEnd())].join("\n");
}
