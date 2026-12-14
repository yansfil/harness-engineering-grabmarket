import type { Wait } from "../domain/partner-point.ts";

/** setTimeout으로 기다린다. 0이면 기다리지 않는다. */
export const timerWait: Wait = (ms) => (ms === 0 ? Promise.resolve() : new Promise((resolve) => setTimeout(resolve, ms)));
