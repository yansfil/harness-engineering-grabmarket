import { randomInt } from "node:crypto";
import type { PartnerIds } from "../domain/payment.ts";

const ID_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** 가상 카드사. 실제 회사 이름은 쓰지 않는다(택배사처럼 가상). */
export const CARD_ISSUERS = ["한울카드", "새벽카드", "다온카드", "누리카드"] as const;

/** 0 이상 bound 미만의 정수를 주는 난수원으로 거래 번호 · 이벤트 번호 · 카드 표시를 만든다. */
export function partnerIdsFrom(nextInt: (bound: number) => number): PartnerIds {
  const code = (length: number): string => Array.from({ length }, () => ID_CHARS[nextInt(ID_CHARS.length)] ?? "X").join("");
  return {
    paymentId: () => `pay_${code(10)}`,
    eventId: () => `evt_${code(12)}`,
    cardLabel: () => {
      const issuer = CARD_ISSUERS[nextInt(CARD_ISSUERS.length)] ?? CARD_ISSUERS[0];
      return `${issuer} ****-${String(nextInt(10_000)).padStart(4, "0")} · 일시불`;
    },
  };
}

/** 앱이 쓰는 무작위 번호 */
export const randomPartnerIds: PartnerIds = partnerIdsFrom((bound) => randomInt(bound));
