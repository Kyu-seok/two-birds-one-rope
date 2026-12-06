/** `npm run voice-test`: the Spread, Bias and rise ticks of every Voice Test results file (#26). */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { RANGE_WIDTH_DB } from "./loudness.ts";
import { TOP_TARGET, UNEVEN_RATIO, VOICE_TEST_TARGETS, voiceTestStats, type VoiceTestResults } from "./voice-test.ts";

const DIR = fileURLToPath(new URL("../../../docs/voice-test/", import.meta.url));

const isNumber = (x: unknown) => typeof x === "number" && Number.isFinite(x);
const HUP_FIELDS = ["target", "peakThrust", "peakDb", "rangeDb", "riseTicks"] as const;

/** Reads one results file, or throws naming what is wrong with it. */
function readResults(file: string): VoiceTestResults {
  const data = JSON.parse(readFileSync(join(DIR, file), "utf8"));
  if (typeof data?.name !== "string" || !data.name) throw new Error(`${file}: no name`);
  if (!Array.isArray(data.hups) || data.hups.length === 0) throw new Error(`${file}: no hups`);
  for (const [i, hup] of data.hups.entries()) {
    const bad = HUP_FIELDS.find((f) => !isNumber(hup?.[f]));
    if (bad) throw new Error(`${file}: hup ${i + 1} has no ${bad}`);
    // An exact match, or the top target would miss the full-Thrust rule.
    if (!(VOICE_TEST_TARGETS as readonly number[]).includes(hup.target)) throw new Error(`${file}: hup ${i + 1} aims at ${hup.target}, not a Voice Test target`);
  }
  return data;
}

const thrust = (x: number | null) => (x === null ? "  –  " : x.toFixed(3));
const signed = (x: number) => `${x >= 0 ? "+" : ""}${x.toFixed(3)}`;
/** A Spread as the Human Model's `voicePeakErrorDb`: `voicePeak` spreads one whole Thrust over `RANGE_WIDTH_DB`. */
const modelDb = (x: number | null) => (x === null ? "–" : `${(x * RANGE_WIDTH_DB).toFixed(1)} dB`);

const files = readdirSync(DIR).filter((f) => f.endsWith(".json")).sort();
if (files.length === 0) {
  console.log("No Voice Test results in docs/voice-test/ yet. Play /?voicetest and commit what it copies there.");
  process.exit(0);
}
let stats;
try {
  stats = voiceTestStats(files.map(readResults));
} catch (e) {
  console.error(String(e instanceof Error ? e.message : e));
  process.exit(1);
}

console.log(`${files.length} results file${files.length === 1 ? "" : "s"} in docs/voice-test/. Spread: sd of the peaks around the player's own average; Bias: average minus target. In Thrust; in brackets, the Spread as the Human Model's voicePeakErrorDb.`);
console.log(`At ${TOP_TARGET} only peaks below 1 count towards Spread; a pile-up at 1 shows in the Bias.\n`);
for (const player of stats.players) {
  console.log(player.name);
  for (const stat of player.targets) {
    const n = stat.spreadHups === stat.hups ? `${stat.hups} hups` : `${stat.hups} hups (${stat.spreadHups} below 1)`;
    console.log(`  ${stat.target.toFixed(2)}  Spread ${thrust(stat.spread)} (${modelDb(stat.spread)})  Bias ${signed(stat.bias)}  ${n}`);
  }
}
console.log(`\nPooled across players`);
for (const stat of stats.pooled) console.log(`  ${stat.target.toFixed(2)}  Spread ${thrust(stat.spread)} (${modelDb(stat.spread)})`);
console.log(`  all   Spread ${thrust(stats.spread)} (${modelDb(stats.spread)})`);
if (stats.riseTicks) console.log(`\nRise ticks: mean ${stats.riseTicks.mean.toFixed(1)}, median ${stats.riseTicks.median} (the Human Model's riseTicks counts the same way)`);
console.log(
  stats.uneven
    ? `\nUneven: one target's pooled Spread is more than ${UNEVEN_RATIO}× another's, so one Spread doesn't fit every target.`
    : `\nEven: no target's pooled Spread is more than ${UNEVEN_RATIO}× another's.`,
);
