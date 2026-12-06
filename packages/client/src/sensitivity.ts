import { SENSITIVITY_DEFAULT, SENSITIVITY_MAX, SENSITIVITY_MIN } from "@tbob/shared";
import { read, write, type KeyValueStore } from "./storage.ts";

const SENSITIVITY_KEY = "tbob.sensitivity";

/** The Sensitivity this browser last set, or the default. */
export function savedSensitivity(storage: KeyValueStore): number {
  const saved = Number(read(storage, SENSITIVITY_KEY));
  return saved >= SENSITIVITY_MIN && saved <= SENSITIVITY_MAX ? saved : SENSITIVITY_DEFAULT;
}

/** Keeps the Sensitivity for this browser, if storage allows. */
export function rememberSensitivity(storage: KeyValueStore, value: number) {
  write(storage, SENSITIVITY_KEY, String(value));
}
