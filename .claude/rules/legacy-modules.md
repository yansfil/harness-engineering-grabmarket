---
paths:
  - "apps/api/src/batch/**"
  - "apps/api/src/coupons/**"
  - "apps/api/src/delivery/**"
  - "apps/api/src/notifications/**"
  - "apps/api/src/points/**"
  - "apps/api/src/returns/**"
  - "apps/api/src/settlement/**"
  - "apps/api/src/legacy/**"
  - "apps/web/src/legacy/**"
---

# 옛 방식 코드

- 그 폴더의 방식을 따른다. 고칠 곳만 고치고 스타일은 그대로 둔다.
- 4계층 구조, 클래스, 엄격한 타입 같은 새 방식으로 옮기거나 고치지 않는다.
- `any`와 `legacy/legacyUtils.ts`의 공용 함수를 쓰는 것이 이 영역의 현재 모양이다.
