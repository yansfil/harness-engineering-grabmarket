# 포인트 모듈

1P = 1원. 규칙 함수는 `domain/pointPolicy.ts`, 잔액을 바꾸는 함수는 `pointManager.ts`, 지급 행사 · 소멸 예정 · CSV는 `pointCampaigns.ts`에 있다. 비율 · 기간 상수는 `../legacy/legacyUtils.ts`의 `CONFIG.POINT_*`다.

## 잔액과 원장

- 잔액(`point_balances`)과 원장(`point_ledger`)은 따로 저장한다. 잔액은 `pointManager`의 함수로만 바꿔, 같은 `tx` 안에서 원장 한 줄(`balance_after` 포함)이 남게 한다.
- 원장 `amount`는 부호를 붙여 저장한다(사용 · 소멸 · 회수는 음수).

## 규칙

| 동작 | 함수 | 규칙 |
| --- | --- | --- |
| 적립 | `earn` | 주문은 쿠폰 · 포인트를 뺀 결제 금액(배송비 포함)의 1%, 원 미만 버림. 소멸 예정일은 365일 뒤. 지급 행사는 주문 없이 `earn`을 쓰고 1인 50,000P까지 |
| 사용 | `use` | 1P 단위, 잔액과 결제 금액(`payable`) 이하. 검사는 `checkUsePoints` |
| 반환 | `refund` | 주문 취소는 쓴 포인트 중 안 돌려준 만큼. 반품은 카드에서 먼저 환불하고 남는 금액만 포인트로. 돌려준 몫은 호출부가 `order_payments.refunded_points`에 적는다 |
| 소멸 | `expireOld` | 배치가 부른다. 기한이 지난 `earn` 줄마다 `min(적립액, 현재 잔액)`을 빼고 `expired = 1` |
| 조정 | `adjust` | 관리자가 더하거나 뺀다. 잔액은 음수가 될 수 없다 |

## 내역 종류

| `kind` | 화면 글자 | 쓰는 곳 |
| --- | --- | --- |
| `earn` | 적립 | 결제, 지급 행사 |
| `use` | 사용 | 결제 |
| `refund` | 환불 | 주문 취소, 반품 승인 |
| `expire` | 소멸 | 소멸 배치 |
| `admin` | 조정 | 관리자 조정, `revokeEarned`(적립 회수) |

종류를 더하거나 바꾸면 함께 고친다: `pointPolicy.ts`(`POINT_KINDS`, `signedAmount`, `ledgerDescription`), `legacyUtils.ts`의 `POINT_KIND_TEXT`(CSV와 정산 리포트도 씀), 웹 `legacy/points-page.tsx`의 `KIND_TONE`.

## 지금 코드의 빈틈

의도인지 확인되지 않은 동작이다. 요청 없이 고치지 말고, 관련 작업이면 먼저 알린다.

- `revokeEarned`를 부르는 곳이 없다. 주문을 취소하거나 반품해도 적립분은 남는다.
- 사용은 어느 적립분에서 빠졌는지 기록하지 않는다. 그래서 이미 쓴 적립분이 만료될 때 나중에 적립한 포인트가 대신 빠질 수 있다.
- `refund`와 양수 `adjust`는 `expires_at`을 적지만, 소멸 · 소멸 예정 조회는 `earn`만 보므로 이 몫은 소멸하지 않는다.

## 모듈 밖에서 포인트를 만지는 곳

- 호출: `checkout/application/`(`use` · `earn` · 검사), `legacy/orderHooks.ts`(취소 반환), `returns/returnManager.ts`(반품 반환), `batch/application/jobs.ts`(소멸, 30일 전 알림)
- 표 직접 접근: `partners/infra/sqlite-partner-point-repository.ts`(결제 직전 잔액 확인), `settlement/infra/reportQueries.ts`(집계), `legacy/legacySeed.ts`(시드. 적립 · 소멸을 따로 구현)
