/**
 * Game sounds, synthesized with Web Audio (no audio files): one short sound for each game moment.
 * They are quiet and short, and the mic keeps echo cancellation on (`mic.ts`), so sound from the
 * speakers doesn't become the player's own Thrust.
 */
import type { Bird } from "@tbob/shared";
import type { Moment } from "./moments.ts";
import { read, write, type KeyValueStore } from "./storage.ts";

const MUTED_KEY = "tbob.muted";

/** Whether this browser's player turned game sounds off. */
export function savedMuted(storage: KeyValueStore): boolean {
  return read(storage, MUTED_KEY) === "1";
}

export function rememberMuted(storage: KeyValueStore, muted: boolean) {
  write(storage, MUTED_KEY, muted ? "1" : "0");
}

/** Overall loudness of game sounds, 0..1: well under the partner's voice. */
const VOLUME = 0.25;
/** The partner's Bird sounds a little further away than your own. */
const PARTNER_VOLUME = 0.6;
/** Pink's voice is pitched a little higher than Blue's, so the two can be told apart. */
const PITCH: Record<Bird, number> = { pink: 1.15, blue: 0.9 };

export interface GameSound {
  /** Plays a sound for each moment (nothing while muted). */
  play(moments: readonly Moment[]): void;
  muted(): boolean;
  setMuted(muted: boolean): void;
}

/** Game sounds for `myBird`'s player, muted or not as this browser last left them. */
export function createGameSound(storage: KeyValueStore, myBird: Bird): GameSound {
  let muted = savedMuted(storage);
  let ctx: AudioContext | null = null;
  let out: GainNode | null = null;

  /** Made on first use: by then the player has clicked to join, so the browser lets it play. */
  function audio(): { ctx: AudioContext; out: GainNode } | null {
    if (!ctx) {
      try {
        ctx = new AudioContext();
      } catch {
        return null;
      }
      out = ctx.createGain();
      out.gain.value = VOLUME;
      out.connect(ctx.destination);
    }
    if (ctx.state === "suspended") void ctx.resume();
    return { ctx, out: out! };
  }

  return {
    play(moments) {
      if (muted || moments.length === 0) return;
      const a = audio();
      if (!a) return;
      for (const m of moments) {
        const level = "bird" in m && m.bird !== myBird ? PARTNER_VOLUME : 1;
        const pitch = "bird" in m ? PITCH[m.bird] : 1;
        SOUNDS[m.kind](new Voice(a.ctx, a.out, level), pitch, m);
      }
    },
    muted: () => muted,
    setMuted(value) {
      muted = value;
      rememberMuted(storage, value);
    },
  };
}

/** The mute button: shows whether game sounds are on and switches them. */
export function setupMuteButton(button: HTMLButtonElement, sound: GameSound) {
  const show = () => {
    button.textContent = sound.muted() ? "Sound off" : "Sound on";
    button.setAttribute("aria-pressed", String(sound.muted()));
  };
  button.onclick = () => {
    sound.setMuted(!sound.muted());
    // Let Space keep working as the test boost.
    button.blur();
    show();
  };
  show();
  button.hidden = false;
}

type Synth = (v: Voice, pitch: number, m: Moment) => void;

/** How loud a sound scaled by `speed` (m/s) is: soft for a gentle one, full by `full`. */
const bySpeed = (m: Moment, full: number) => ("speed" in m ? Math.min(1, 0.3 + m.speed / full) : 1);

const SOUNDS: Record<Moment["kind"], Synth> = {
  // A soft scuff.
  step: (v, pitch) => v.noise({ at: 0, length: 0.04, band: 1600 * pitch, gain: 0.25 }),
  // A rising chirp.
  jump: (v, pitch) => v.tone({ at: 0, length: 0.14, from: 380 * pitch, to: 820 * pitch, wave: "triangle", gain: 0.5 }),
  // A thump, harder the faster it came down.
  landing: (v, pitch, m) => {
    const k = bySpeed(m, 9);
    v.tone({ at: 0, length: 0.12, from: 150 * pitch, to: 55, wave: "sine", gain: 0.9 * k });
    v.noise({ at: 0, length: 0.05, band: 500, gain: 0.3 * k });
  },
  // A knock and a wobbly boing.
  bonk: (v, pitch) => {
    v.noise({ at: 0, length: 0.03, band: 2500, gain: 0.5 });
    v.tone({ at: 0, length: 0.25, from: 700 * pitch, to: 260 * pitch, wave: "square", gain: 0.25, wobble: 18 });
  },
  // A low twang, harder the faster the Birds were flying apart.
  ropeTaut: (v, _pitch, m) => {
    const k = bySpeed(m, 6);
    v.tone({ at: 0, length: 0.3, from: 130, to: 110, wave: "sawtooth", gain: 0.45 * k, lowpass: [2400, 250] });
  },
  // A falling whistle.
  fall: (v, pitch) => v.tone({ at: 0, length: 0.6, from: 1000 * pitch, to: 240 * pitch, wave: "sine", gain: 0.35 }),
  // Three notes down: the Run is over.
  runEnd: (v) => {
    [392, 330, 262].forEach((hz, i) => v.tone({ at: i * 0.22, length: i === 2 ? 0.5 : 0.2, from: hz, to: hz, wave: "triangle", gain: 0.5 }));
  },
};

interface ToneSpec {
  /** Seconds from now. */
  at: number;
  length: number;
  /** Start and end pitch (Hz), swept exponentially. */
  from: number;
  to: number;
  wave: OscillatorType;
  gain: number;
  /** Vibrato rate (Hz). */
  wobble?: number;
  /** A low-pass filter swept from and to these frequencies (Hz). */
  lowpass?: [number, number];
}

interface NoiseSpec {
  at: number;
  length: number;
  /** Centre of the band-pass (Hz). */
  band: number;
  gain: number;
}

/** Plays short notes and noise bursts into one output, at one level. */
class Voice {
  constructor(
    private ctx: AudioContext,
    private out: AudioNode,
    private level: number,
  ) {}

  /** A gain that rises fast and dies away over `length`, then the node to feed it. */
  private envelope(start: number, length: number, gain: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0001, gain * this.level), start + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, start + length);
    g.connect(this.out);
    return g;
  }

  tone(s: ToneSpec) {
    const start = this.ctx.currentTime + s.at;
    const osc = this.ctx.createOscillator();
    osc.type = s.wave;
    osc.frequency.setValueAtTime(s.from, start);
    osc.frequency.exponentialRampToValueAtTime(s.to, start + s.length);
    let into: AudioNode = this.envelope(start, s.length, s.gain);
    if (s.lowpass) {
      const f = this.ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.setValueAtTime(s.lowpass[0], start);
      f.frequency.exponentialRampToValueAtTime(s.lowpass[1], start + s.length);
      f.connect(into);
      into = f;
    }
    osc.connect(into);
    if (s.wobble) {
      const lfo = this.ctx.createOscillator();
      const depth = this.ctx.createGain();
      lfo.frequency.value = s.wobble;
      depth.gain.value = s.from * 0.08;
      lfo.connect(depth).connect(osc.frequency);
      lfo.start(start);
      lfo.stop(start + s.length);
    }
    osc.start(start);
    osc.stop(start + s.length + 0.02);
  }

  noise(s: NoiseSpec) {
    const start = this.ctx.currentTime + s.at;
    const src = this.ctx.createBufferSource();
    src.buffer = noiseBuffer(this.ctx);
    const f = this.ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = s.band;
    f.Q.value = 1.2;
    src.connect(f).connect(this.envelope(start, s.length, s.gain));
    src.start(start);
    src.stop(start + s.length + 0.02);
  }
}

/** Half a second of white noise, made once per AudioContext. */
const noiseBuffers = new WeakMap<AudioContext, AudioBuffer>();
function noiseBuffer(ctx: AudioContext): AudioBuffer {
  let buf = noiseBuffers.get(ctx);
  if (!buf) {
    buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate / 2), ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noiseBuffers.set(ctx, buf);
  }
  return buf;
}
