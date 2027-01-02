---
paths:
  - "apps/web/**"
---

# 화면 코드

- 금액 표기는 `@grabmarket/shared`의 `formatWon`을 쓴다(`lib/format.ts`의 `krw()`가 감싼다). `src/legacy/`는 음수 · 소수 금액이 있어 `legacy/money.ts`를 쓴다.
- 주문 상태 글자는 `@grabmarket/contracts`의 `ORDER_STATUS_LABELS`를 쓴다(결제완료 · 배송준비 · 배송중 · 배송완료 · 취소됨).
- 사용자 역할은 고객 · 상담원 · 운영자로 부른다.
- 기획전 기간은 보여 주는 글자일 뿐이다. 진행 중인지 계산하지 않는다.
- 기획전 배너 사진은 `public/images/events/banner-<slug>.webp`, 상품 사진은 `public/images/products/<key>-<변형 순번>.webp`다.
