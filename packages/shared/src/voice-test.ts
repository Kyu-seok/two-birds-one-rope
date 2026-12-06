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
  const thrust = loudness.map((l) => loudnessToThrust(l, range));
  const db = loudness.map(loudnessToDb);
  const crossed = thrust.findIndex((t) => t >= PHYSICS.jumpThreshold);
  const [from, to] = crossed < 0 ? [0, db.length] : [crossed, Math.min(db.length, crossed + 1 + BOOST_TICKS)];

  // The loudest tick, which is also the highest Thrust; past full Thrust it still tells ties apart.
  let peak = from;
  for (let i = from; i < to; i++) if (db[i]! > db[peak]!) peak = i;

  // The voicing that leads to the peak starts after the last silent tick before it.
  let onset = peak;
  while (onset > 0 && thrust[onset - 1]! > 0) onset--;
  return { peakThrust: thrust[peak] ?? 0, peakDb: db[peak] ?? loudnessToDb(0), riseTicks: peak - onset + 1 };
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
export interface VoiceTestHup {
  /** The Thrust the player aimed for. */
  target: number;
  peakThrust: number;
  peakDb: number;
  /** The player's range width in dB (`fullDb - floorDb`): how many dB one whole Thrust took. */
  rangeDb: number;
  riseTicks: number;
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

export interface LevelStats {
  target: number;
  /** Scored hups at this target. */
  hups: number;
  /** Average peak minus target, in Thrust, over every hup (a pile-up at full Thrust shows here). */
  bias: number;
  /** The sd of the peaks around their own average, in Thrust; null with under two hups to measure. */
  spread: number | null;
  /** The same, of the raw peak dB: the unit the Human Model's voice flaw is in. */
  spreadDb: number | null;
  /** The hups the Spread was measured on: at the top target, those that peaked below full Thrust. */
  spreadHups: number;
}

export interface PooledSpread {
  /** Thrust, and the same in raw peak dB; null with nothing to measure. */
  spread: number | null;
  spreadDb: number | null;
}

/** A level's pooled Spread differing from another's by more than this many times is flagged. */
export const UNEVEN_RATIO = 1.5;

/** Its own Spread is every player and level pooled together. */
export interface VoiceTestStats extends PooledSpread {
  players: { name: string; levels: LevelStats[] }[];
  /** Each level's Spread pooled across players. */
  pooled: (PooledSpread & { target: number })[];
  /** Whether one level's pooled Spread is more than `UNEVEN_RATIO` times another's. */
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

function levelStats(target: number, hups: VoiceTestHup[]): LevelStats {
  // A peak at full Thrust says only "at least 1": it is clamped, so it would shrink the Spread.
  const measured = target === TOP_TARGET ? hups.filter((h) => h.peakThrust < 1) : hups;
  return {
    target,
    hups: hups.length,
    bias: mean(hups.map((h) => h.peakThrust)) - target,
    spread: sd(measured.map((h) => h.peakThrust)),
    spreadDb: sd(measured.map((h) => h.peakDb)),
    spreadHups: measured.length,
  };
}

/** Groups hups by a key, in first-seen order. */
function groupBy<T, K>(items: T[], key: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return groups;
}

/**
 * Spreads pooled the usual way: each player's variance around their own average, weighted by its
 * degrees of freedom (hups − 1), so one player's Bias never counts as Spread.
 */
function pool(levels: LevelStats[]): PooledSpread {
  const measured = levels.filter((l) => l.spread !== null);
  const df = measured.reduce((a, l) => a + l.spreadHups - 1, 0);
  const pooled = (sdOf: (l: LevelStats) => number) =>
    df === 0 ? null : Math.sqrt(measured.reduce((a, l) => a + (l.spreadHups - 1) * sdOf(l) ** 2, 0) / df);
  return { spread: pooled((l) => l.spread!), spreadDb: pooled((l) => l.spreadDb!) };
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
    const levels = [...byTarget].sort(([a], [b]) => a - b).map(([target, hups]) => levelStats(target, hups));
    return { name, levels };
  });
  const allLevels = players.flatMap((p) => p.levels);
  const pooled = [...groupBy(allLevels, (l) => l.target)]
    .sort(([a], [b]) => a - b)
    .map(([target, levels]) => ({ target, ...pool(levels) }));
  const spreads = pooled.flatMap((l) => (l.spread === null ? [] : [l.spread]));
  const rise = files.flatMap((f) => f.hups.filter((h) => h.peakThrust > 0).map((h) => h.riseTicks));
  return {
    players,
    pooled,
    ...pool(allLevels),
    uneven: spreads.length > 1 && Math.max(...spreads) > UNEVEN_RATIO * Math.min(...spreads),
    riseTicks: rise.length === 0 ? null : { mean: mean(rise), median: median(rise) },
  };
}
