import type { Bird, PerBird, RunState, WorldState } from "@tbob/shared";

/** Everything one drawn frame shows. */
export interface Frame {
  world: WorldState;
  /** The Run, for its countdown and Distance. */
  run: RunState;
  /** What each Bird is doing this frame: own Bird from the local mic, partner's from the server. */
  thrust: PerBird<number>;
  present: PerBird<boolean>;
  myBird: Bird;
  myLoudness: number;
  pings: PerBird<number | null>;
  roomCode: string;
  dt: number;
}
