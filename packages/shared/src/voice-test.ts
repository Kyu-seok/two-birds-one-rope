/**
 * The Voice Test (#26): one player hups at target Thrusts and we record where each peak lands,
 * to measure the voice flaws the Human Model (ADR 0009) assumes.
 */
import { loudnessToDb, loudnessToThrust, type Calibration, type ThrustRange } from "./loudness.ts";
import { TICK_MS } from "./messages.ts";
import { PHYSICS } from "./physics.ts";

export interface HupPeak {
  /** The peak's Thrust, clamped at 1 as in the game. */
  peakThrust: number;
  /** The peak's raw Loudness in dBFS, which is not clamped. */
  peakDb: number;
  /**
   * Ticks from the voice starting (the first tick with any Thrust after silence) to the peak, both
   * counted, as the Human Model's `riseTicks` counts them: a peak on the first voiced tick is 1.
   */
  riseTicks: number;
}

/**
 * The ticks after take-off whose Thrust still shapes a jump, counted as `stepBird` counts air time:
 * it boosts while air time, a tick's length added each tick, is under `jumpBoostSeconds`.
 */
const BOOST_TICKS = (() => {
  let ticks = 0;
  for (let airTime = TICK_MS / 1000; airTime < PHYSICS.jumpBoostSeconds; airTime += TICK_MS / 1000) ticks++;
  return ticks;
})();

/**
 * Where one hup peaked, from its Loudness sampled once a tick (the mic's smoothed Loudness, as
 * the game reads it). The peak is the highest Thrust in the jump boost after Thrust first crosses
 * the jump threshold. A hup that never crosses it still counts, peaking over its whole length:
 * dropping it would make the Spread look smaller than it is.
 */
export function hupPeak(loudness: number[], range: ThrustRange): HupPeak {
  const thrust = hupThrust(loudness, range);
  const db = loudness.map(loudnessToDb);
  const takeOff = jumpBoost(thrust);
  const [from, to] = takeOff ? [takeOff.from, Math.min(thrust.length, takeOff.to)] : [0, thrust.length];

  // The loudest tick, which is also the highest Thrust; past full Thrust it still tells ties apart.
  let loudest = from;
  for (let i = from; i < to; i++) if (db[i]! > db[loudest]!) loudest = i;
  // The game sees the peak from the first tick at that Thrust: a clamped hup peaks on reaching 1.
  let peak = loudest;
  while (peak > from && thrust[peak - 1] === thrust[loudest]) peak--;

  // The voicing that leads to the peak starts after the last silent tick before it.
  let onset = peak;
  while (onset > 0 && thrust[onset - 1]! > 0) onset--;
  return { peakThrust: thrust[peak] ?? 0, peakDb: db[loudest] ?? loudnessToDb(0), riseTicks: peak - onset + 1 };
}

/** Each tick's Thrust, through the same Loudness → Thrust mapping as play. */
function hupThrust(loudness: number[], range: ThrustRange): number[] {
  return loudness.map((l) => loudnessToThrust(l, range));
}

/**
 * The ticks [from, to) whose Thrust shapes the jump: take-off, where Thrust first crosses the jump
 * threshold, and the boost after it. `to` may run past the end of the hup. Null if it never crosses.
 */
function jumpBoost(thrust: number[]): { from: number; to: number } | null {
  const from = thrust.findIndex((t) => t >= PHYSICS.jumpThreshold);
  return from < 0 ? null : { from, to: from + 1 + BOOST_TICKS };
}

/**
 * Why a hup's window can't measure it, so it is asked for again: `early`, voice already going when
 * the window opened, so its start and maybe its peak were missed; `late`, a take-off too near the
 * end for its boost to fit. A silent hup is no problem: it is a hup that missed low, and it counts.
 */
export function hupTimingProblem(loudness: number[], range: ThrustRange): "early" | "late" | null {
  const thrust = hupThrust(loudness, range);
  if (thrust[0]! > 0) return "early";
  const takeOff = jumpBoost(thrust);
  if (takeOff && takeOff.to > thrust.length) return "late";
  return null;
}

/** The target Thrusts, each hupped `HUPS_PER_TARGET` times in a scored Voice Test. */
export const VOICE_TEST_TARGETS = [0.65, 0.8, 0.95] as const;
/** At the top target a peak can pile up at full Thrust, which says only "at least 1". */
export const TOP_TARGET = VOICE_TEST_TARGETS[VOICE_TEST_TARGETS.length - 1];

export const WARM_UP_HUPS = 5;
export const HUPS_PER_TARGET = 8;

/** The hups of one Voice Test in order: unscored warm-ups, then the scored hups shuffled. */
export function voiceTestSequence(random: () => number = Math.random): { target: number; warmUp: boolean }[] {
  const pick = () => VOICE_TEST_TARGETS[Math.floor(random() * VOICE_TEST_TARGETS.length)]!;
  const warmUps = Array.from({ length: WARM_UP_HUPS }, () => ({ target: pick(), warmUp: true }));
  const scored = VOICE_TEST_TARGETS.flatMap((target) => Array.from({ length: HUPS_PER_TARGET }, () => ({ target, warmUp: false })));
  for (let i = scored.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [scored[i], scored[j]] = [scored[j]!, scored[i]!];
  }
  return [...warmUps, ...scored];
}

/** One scored hup, as a results file records it. */
export interface VoiceTestHup extends HupPeak {
  /** The Thrust the player aimed for. */
  target: number;
  /** The player's range width in dB (`fullDb - floorDb`): how many dB one whole Thrust took. */
  rangeDb: number;
}

/** What "Copy results" gives, committed as `docs/voice-test/<name>-<date>.json`. No Browser ID. */
export interface VoiceTestResults {
  name: string;
  /** YYYY-MM-DD. */
  date: string;
  sensitivity: number;
  calibration: Calibration;
  hups: VoiceTestHup[];
}

export interface PooledSpread {
  /**
   * The sd of the peaks around each player's own average, in Thrust; null with nothing to measure.
   * The Human Model's `voicePeakErrorDb` is this times `RANGE_WIDTH_DB`, the dB `voicePeak` spreads
   * one whole Thrust over; not the sd of the raw peak dB, as a player's own range is seldom that wide.
   */
  spread: number | null;
}

/** One player's hups at one target. Its Spread needs two hups to measure. */
export interface TargetStats extends PooledSpread {
  target: number;
  /** Scored hups at this target. */
  hups: number;
  /** Average peak minus target, in Thrust, over every hup (a pile-up at full Thrust shows here). */
  bias: number;
  /** The hups the Spread was measured on: at the top target, those that peaked below full Thrust. */
  spreadHups: number;
}

/** A target's pooled Spread differing from another's by more than this many times is flagged. */
export const UNEVEN_RATIO = 1.5;

/** Its own Spread is every player and target pooled together. */
export interface VoiceTestStats extends PooledSpread {
  players: { name: string; targets: TargetStats[] }[];
  /** Each target's Spread pooled across players. */
  pooled: (PooledSpread & { target: number })[];
  /** Whether one target's pooled Spread is more than `UNEVEN_RATIO` times another's. */
  uneven: boolean;
  /** Over every scored hup. */
  riseTicks: { mean: number; median: number } | null;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Sample sd (n − 1), or null with under two values. */
function sd(xs: number[]): number | null {
  if (xs.length < 2) return null;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
}

function targetStats(target: number, hups: VoiceTestHup[]): TargetStats {
  // A peak at full Thrust says only "at least 1": it is clamped, so it would shrink the Spread.
  const measured = target === TOP_TARGET ? hups.filter((h) => h.peakThrust < 1) : hups;
  return {
    target,
    hups: hups.length,
    bias: mean(hups.map((h) => h.peakThrust)) - target,
    spread: sd(measured.map((h) => h.peakThrust)),
    spreadHups: measured.length,
  };
}

/** Groups items by a key, in first-seen order. */
function groupBy<T, K>(items: T[], key: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return groups;
}

/**
 * Spreads pooled the usual way: each player's variance around their own average, weighted by its
 * degrees of freedom (hups − 1), so one player's Bias never counts as Spread.
 */
function pool(stats: TargetStats[]): PooledSpread {
  const measured = stats.filter((stat) => stat.spread !== null);
  const df = measured.reduce((a, stat) => a + stat.spreadHups - 1, 0);
  const variance = measured.reduce((a, stat) => a + (stat.spreadHups - 1) * stat.spread! ** 2, 0);
  return { spread: df === 0 ? null : Math.sqrt(variance / df) };
}

function median(xs: number[]): number {
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = sorted.length / 2;
  return Number.isInteger(mid) ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[Math.floor(mid)]!;
}

/** The figures `npm run voice-test` prints, from every results file. A player's files are pooled by name. */
export function voiceTestStats(files: VoiceTestResults[]): VoiceTestStats {
  const byPlayer = groupBy(files, (f) => f.name);
  const players = [...byPlayer].map(([name, fs]) => {
    const byTarget = groupBy(fs.flatMap((f) => f.hups), (h) => h.target);
    const targets = [...byTarget].sort(([a], [b]) => a - b).map(([target, hups]) => targetStats(target, hups));
    return { name, targets };
  });
  const allTargets = players.flatMap((p) => p.targets);
  const pooled = [...groupBy(allTargets, (stat) => stat.target)]
    .sort(([a], [b]) => a - b)
    .map(([target, stats]) => ({ target, ...pool(stats) }));
  const spreads = pooled.flatMap((stat) => (stat.spread === null ? [] : [stat.spread]));
  const rise = files.flatMap((f) => f.hups.filter((h) => h.peakThrust > 0).map((h) => h.riseTicks));
  return {
    players,
    pooled,
    ...pool(allTargets),
    uneven: spreads.length > 1 && Math.max(...spreads) > UNEVEN_RATIO * Math.min(...spreads),
    riseTicks: rise.length === 0 ? null : { mean: mean(rise), median: median(rise) },
  };
}
