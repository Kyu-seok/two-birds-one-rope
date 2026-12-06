import {
  HUPS_PER_TARGET,
  PHYSICS,
  WARM_UP_HUPS,
  TICK_MS,
  VOICE_TEST_TARGETS,
  calibratedRange,
  hupPeak,
  hupTimingProblem,
  loudnessToThrust,
  voiceTestSequence,
  voiceTestStats,
  type Calibration,
  type ThrustRange,
  type VoiceTestHup,
  type VoiceTestResults,
} from "@tbob/shared";
import { runCalibration } from "./calibration.ts";
import { KEYS_MODE, keyboardThrust } from "./keys.ts";
import { openMic, type Mic } from "./mic.ts";
import { BIRD_COLORS, drawOwnMeter } from "./render.ts";
import { savedCalibration } from "./saved-calibration.ts";
import { savedSensitivity } from "./sensitivity.ts";

/** Opens the Voice Test (#26) instead of the game: `/?voicetest`. */
export const VOICE_TEST_MODE = new URLSearchParams(location.search).has("voicetest");

/** The pause before each hup, the time to hup in, and how long its peak marker shows. */
const READY_MS = 1000;
const HUP_MS = 1500;
const RESULT_MS = 1200;
/** How far either side of the target the band on the meter reaches, in Thrust. */
const BAND_HALF_WIDTH = 0.02;
const METER_HEIGHT = 220;
/** How many times one hup is asked for, mistimed, before the last try is kept as it is. */
const MAX_TRIES = 3;
/** What the player is told when a hup is asked for again. */
const AGAIN = {
  early: "Too soon: wait for Hup!",
  late: "A little late.",
} as const;

/**
 * One player measures how far their jump peaks land from a target Thrust, with the same
 * Calibration, Sensitivity, smoothed Loudness and own meter as the game. It needs no Room or server.
 */
export function voiceTest(body: HTMLElement) {
  body.innerHTML = `<p><strong>Voice Test</strong></p>
    <p>Measure how closely your voice hits the jump you aim for. You'll do ${WARM_UP_HUPS} practice hups, then
      ${HUPS_PER_TARGET * VOICE_TEST_TARGETS.length} that count: each time, a short "hup!" that peaks inside the band on the meter.</p>
    <p class="hint">It takes about two minutes. Use the mic and room you play in.</p>
    <button id="vt-start">Start</button>`;
  document.getElementById("vt-start")!.onclick = () => void start(body);
}

async function start(body: HTMLElement) {
  let mic: Mic;
  let calibration: Calibration;
  const sensitivity = savedSensitivity(localStorage);
  if (KEYS_MODE) {
    // No mic (dev only): number keys stand in for the voice, through the same Loudness → Thrust
    // path. Any Calibration does, since a key gives the same Thrust whatever its range.
    calibration = { noiseFloorDb: -70, fullVoiceDb: -40 };
    mic = keysMic(calibratedRange(calibration, sensitivity));
  } else {
    try {
      mic = await openMic();
    } catch {
      body.innerHTML = `<p class="error">The Voice Test needs your microphone. Allow it and reload.</p>`;
      return;
    }
    calibration = savedCalibration(localStorage) ?? (await runCalibration(mic, body));
  }
  const range = calibratedRange(calibration, sensitivity);
  const hups = await runHups(mic, range, body);
  showResults(body, { sensitivity, calibration, hups });
}

/** A Mic driven by the number keys: each key's Thrust turned back into the Loudness that gives it. */
function keysMic(range: ThrustRange): Mic {
  const keys = keyboardThrust();
  return { loudness: () => 10 ** ((range.floorDb + keys() * (range.fullDb - range.floorDb)) / 20) };
}

async function runHups(mic: Mic, range: ThrustRange, body: HTMLElement): Promise<VoiceTestHup[]> {
  body.innerHTML = `<p class="vt-count"></p>
    <div class="vt-stage"><canvas class="vt-meter"></canvas><p class="vt-cue"></p></div>`;
  const count = body.querySelector<HTMLElement>(".vt-count")!;
  const cue = body.querySelector<HTMLElement>(".vt-cue")!;
  const canvas = body.querySelector<HTMLCanvasElement>(".vt-meter")!;
  const ctx = canvas.getContext("2d")!;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = canvas.clientWidth * dpr;
  canvas.height = canvas.clientHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  let target = 0;
  let marker: number | undefined;
  let running = true;
  const frame = () => {
    if (!running) return;
    ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
    drawOwnMeter(ctx, {
      x: 24,
      y: (canvas.clientHeight - METER_HEIGHT) / 2,
      height: METER_HEIGHT,
      thrust: loudnessToThrust(mic.loudness(), range),
      color: BIRD_COLORS.pink,
      band: [target - BAND_HALF_WIDTH, target + BAND_HALF_WIDTH],
      marker,
    });
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  const scored: VoiceTestHup[] = [];
  const sequence = voiceTestSequence();
  const warmUps = sequence.filter((h) => h.warmUp).length;
  for (const [i, hup] of sequence.entries()) {
    target = hup.target;
    marker = undefined;
    count.textContent = hup.warmUp ? `Practice ${i + 1} of ${warmUps}` : `Hup ${i + 1 - warmUps} of ${sequence.length - warmUps}`;
    let samples: number[];
    let ready = `Get ready: aim for ${target.toFixed(2)}`;
    for (let tries = 1; ; tries++) {
      cue.textContent = ready;
      await wait(READY_MS);
      cue.textContent = "Hup!";
      samples = await sampleTicks(mic, HUP_MS);
      const problem = hupTimingProblem(samples, range);
      // A room too noisy for its Calibration starts every window voiced: keep the hup rather than ask forever.
      if (!problem || tries === MAX_TRIES) break;
      ready = `${AGAIN[problem]} Again, aim for ${target.toFixed(2)}`;
    }
    const peak = hupPeak(samples, range);
    marker = peak.peakThrust;
    cue.textContent = `Peaked at ${peak.peakThrust.toFixed(2)}${peak.peakThrust < PHYSICS.jumpThreshold ? " (no jump)" : ""}`;
    if (!hup.warmUp) {
      scored.push({
        target,
        peakThrust: round(peak.peakThrust, 4),
        peakDb: round(peak.peakDb, 2),
        rangeDb: round(range.fullDb - range.floorDb, 2),
        riseTicks: peak.riseTicks,
      });
    }
    await wait(RESULT_MS);
  }
  running = false;
  return scored;
}

/** The mic's smoothed Loudness once a tick for `ms`, as the game samples it to send Thrust. */
function sampleTicks(mic: Mic, ms: number): Promise<number[]> {
  const samples: number[] = [];
  return new Promise((resolve) => {
    const timer = setInterval(() => {
      samples.push(mic.loudness());
      if (samples.length * TICK_MS >= ms) {
        clearInterval(timer);
        resolve(samples);
      }
    }, TICK_MS);
  });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const round = (x: number, places: number) => Math.round(x * 10 ** places) / 10 ** places;

/** Today in the player's own time zone, YYYY-MM-DD. */
function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The end screen: a summary, and the results as JSON under a name the player types. */
function showResults(body: HTMLElement, measured: Omit<VoiceTestResults, "name" | "date">) {
  const date = today();
  const calibration = {
    noiseFloorDb: round(measured.calibration.noiseFloorDb, 2),
    fullVoiceDb: round(measured.calibration.fullVoiceDb, 2),
  };
  const json = (name: string) => JSON.stringify({ name, date, ...measured, calibration } satisfies VoiceTestResults, null, 2);

  const [mine] = voiceTestStats([{ name: "", date, ...measured }]).players;
  const rows = VOICE_TEST_TARGETS.map((target) => {
    const stat = mine?.targets.find((s) => s.target === target);
    if (!stat) return "";
    const spread = stat.spread === null ? "–" : stat.spread.toFixed(3);
    return `<tr><td>${target.toFixed(2)}</td><td>${(target + stat.bias).toFixed(3)}</td><td>${spread}</td></tr>`;
  }).join("");

  body.innerHTML = `<p><strong>Done: thank you!</strong></p>
    <table class="vt-summary">
      <tr><th>Target</th><th>Average peak</th><th>Spread</th></tr>${rows}
    </table>
    <p>Type a name for your results, copy them, and send them to whoever asked you to take the test.</p>
    <p><input id="vt-name" class="link" placeholder="Your name" maxlength="30" autocomplete="off" /></p>
    <p><button id="vt-copy" disabled>Copy results</button> <span id="vt-copied" class="hint"></span></p>
    <textarea id="vt-json" class="link" rows="6" readonly hidden></textarea>`;
  const input = document.getElementById("vt-name") as HTMLInputElement;
  const copy = document.getElementById("vt-copy") as HTMLButtonElement;
  const copied = document.getElementById("vt-copied")!;
  const fallback = document.getElementById("vt-json") as HTMLTextAreaElement;
  // The name becomes part of a file name: docs/voice-test/<name>-<date>.json.
  const name = () => input.value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  input.oninput = () => {
    copy.disabled = !name();
    copied.textContent = "";
    // Its JSON has the old name in it.
    fallback.hidden = true;
  };
  copy.onclick = async () => {
    const text = json(name());
    try {
      await navigator.clipboard.writeText(text);
      copied.textContent = `Copied: save it as ${name()}-${date}.json`;
    } catch {
      // No clipboard (an insecure page, or refused): show the JSON to copy by hand.
      fallback.value = text;
      fallback.hidden = false;
      fallback.select();
      copied.textContent = "Copy the text below by hand";
    }
  };
}
