---
paths:
  - "apps/api/src/auth/**"
  - "apps/api/src/catalog/**"
  - "apps/api/src/checkout/**"
  - "apps/api/src/events/**"
  - "apps/api/src/inventory/**"
  - "apps/api/src/mcp/**"
  - "apps/api/src/orders/**"
  - "apps/api/src/partners/**"
  - "apps/api/src/reviews/**"
  - "apps/api/src/shared/**"
  - "apps/api/src/support/**"
---

# 새 방식 모듈 (4계층)

| 계층 | 하는 일 | import해도 되는 것 |
| --- | --- | --- |
| `web` | 라우트 등록, 요청 검사(contracts의 zod), mapper | 같은 모듈의 application, contracts |
| `application` | 유스케이스(service), 트랜잭션 경계 | 같은 모듈의 domain, 다른 모듈의 application |
| `domain` | 엔터티, 규칙, 상태 전이 함수, repository 인터페이스 | shared(`Money` · `Clock`)만 |
| `infra` | repository 구현(SQL) | 같은 모듈의 domain, db |

- `web`이 `infra`를 직접 부르거나, `domain`이 `infra` · `web`을 부르지 않는다.
- controller는 요청 검사 → service 호출 → mapper 호출 → 응답만 한다.
- 요청과 응답 모양은 `packages/contracts`의 zod 스키마가 정하고, mapper는 그 타입을 돌려준다.
- `any`를 쓰지 않는다.
- 통합 테스트는 `composeApp`에 `createTestDatabase()`와 `FixedClock`을 넘긴다.

`checkout`은 `web` · `application` 두 계층뿐이다. 현재 코드는 `any`와 `legacy/legacyUtils.ts`를 쓰고 있어 위 규칙과 다르다.
