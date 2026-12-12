import type { Clock } from "@grabmarket/shared";
import type { PartnerPointRepository, Wait } from "../domain/partner-point.ts";

/** 가짜 제휴 포인트사. 예전 시스템과 잔액이 어긋나는 일이 있어 결제 직전에 맞춰 본다(응답이 느리다). */
export class PartnerPointService {
  readonly #points: PartnerPointRepository;
  readonly #wait: Wait;
  readonly #latencyMs: number;
  readonly #clock: Clock;

  constructor(points: PartnerPointRepository, wait: Wait, latencyMs: number, clock: Clock) {
    if (!Number.isInteger(latencyMs) || latencyMs < 0) throw new RangeError(`제휴 포인트 응답 시간은 0 이상의 정수여야 합니다: ${String(latencyMs)}`);
    this.#points = points;
    this.#wait = wait;
    this.#latencyMs = latencyMs;
    this.#clock = clock;
  }

  /** 제휴 포인트사가 알려 준 잔액 */
  async confirmBalance(userId: number): Promise<number> {
    const started = this.#clock.now().getTime();
    await this.#wait(this.#latencyMs);
    const balance = this.#points.balanceOf(userId);
    console.log(JSON.stringify({ event: "point_partner_checked", userId, ms: this.#clock.now().getTime() - started }));
    return balance;
  }
}
