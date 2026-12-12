// 가짜 제휴 포인트사: 결제 직전에 잔액을 한 번 더 확인해 준다. 응답이 느리다.

/** 제휴 포인트사가 잔액 확인에 걸리는 시간 */
export const PARTNER_POINT_LATENCY_MS = 1500;

/** ms만큼 기다린다. 테스트는 0을 넘겨 기다리지 않는다. */
export type Wait = (ms: number) => Promise<void>;

export interface PartnerPointRepository {
  /** 제휴 포인트사가 알고 있는 고객 잔액. 잔액 줄이 없으면 0. */
  balanceOf(userId: number): number;
}
