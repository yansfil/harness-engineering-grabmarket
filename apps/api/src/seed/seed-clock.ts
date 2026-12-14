import type { Clock } from "@grabmarket/shared";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 시드를 처음 짠 기준 시각(2026-11-14 00:00Z, 한국 09:00). 테스트는 이 시각으로 시드를 돌려 같은 데이터인지 본다.
 * 시드 코드에 날짜로 적어 둔 값(쿠폰 기간 등)은 이 시각일 때의 날짜이고, 다른 기준 시각에서는 그만큼 옮겨 쓴다.
 */
export const SEED_REFERENCE_DATE = new Date("2026-11-14T00:00:00.000Z");

/**
 * db:reset이 쓰는 시드 기준 시각: 지금보다 미래가 아닌 가장 가까운 00:00Z(한국 09:00).
 * 하루 안에서는 언제 돌려도 기준이 같아 같은 데이터가 나오고, 데이터에 지금보다 늦은 시각이 생기지 않는다.
 */
export function seedBaseDateAt(now: Date): Date {
  return new Date(Math.floor(now.getTime() / DAY_MS) * DAY_MS);
}

/** 기준 시각이 처음 짠 기준 시각에서 며칠 옮겨졌는지. 시드는 날짜 단위로만 옮겨 날짜별 건수가 그대로 남는다. */
export function seedShiftDays(baseDate: Date): number {
  const shift = (baseDate.getTime() - SEED_REFERENCE_DATE.getTime()) / DAY_MS;
  if (!Number.isInteger(shift)) throw new RangeError(`시드 기준 시각은 00:00Z여야 합니다: ${baseDate.toISOString()}`);
  return shift;
}

/** 처음 짠 기준 시각일 때의 시각(예: 쿠폰 시작일)을 지금 기준 시각으로 옮긴다. */
export function shiftFromReference(baseDate: Date, at: Date): Date {
  return new Date(at.getTime() + seedShiftDays(baseDate) * DAY_MS);
}

/** 시드가 과거 시각으로 주문을 만들 때 쓰는 시계. set으로만 움직인다. */
export class SeedClock implements Clock {
  #at: Date;

  constructor(at: Date) {
    this.#at = at;
  }

  now(): Date {
    return this.#at;
  }

  set(at: Date): void {
    this.#at = at;
  }
}
