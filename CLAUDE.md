# 그랩마켓

## 목적

가상의 교육용 쇼핑몰: API 서버(Express 5)와 웹(React + Vite)을 npm workspaces로 묶은 레포.

## 자주 쓰는 명령

| 명령 | 하는 일 |
| --- | --- |
| `npm run dev` | 개발 서버. API 127.0.0.1:3001 (`/api/health`), 웹 127.0.0.1:5173 |
| `npm test` | 테스트만 |
| `npm run db:reset` | DB를 지우고 마이그레이션 + 시드 |
| `npm run gen` | `packages/contracts`의 생성물 다시 만들기 |
| `npm run verify` | **끝났다고 말하기 전에 돌린다.** 타입 검사, lint, 테스트, 빌드 |
| `npm run ci` | 커밋한 뒤 PR 검사와 같은 검사 |

## 코드 지도

| 위치 | 내용 |
| --- | --- |
| `apps/api/src` | API. 진입점 `main.ts`, 조립 `composition.ts`, 환경 변수 `config.ts`, 모듈별 폴더 |
| `apps/web/src` | 웹. 화면 경로 `router.tsx`, 화면 `routes/`, Tailwind 토큰 `styles.css` |
| `packages/contracts` | 요청·응답 zod 스키마, 경로 상수, `generated/`(생성물) |
| `packages/db` | SQLite 연결, `migrations/`, 테스트용 메모리 DB |
| `packages/shared` | `Money`, `Clock` |
| `tests` | API 통합 테스트(supertest) |
| `tools`, `scripts` | 관찰 · 실습 도구, npm 명령의 스크립트 |
| `docs` | 개발 문서(위키) |

## 꼭 지킬 것

- DB 스키마는 `packages/db/migrations/`에 다음 번호 파일을 새로 만들어 바꾸고, 기존 파일은 고치지 않는다. ([DB 마이그레이션](docs/DB_마이그레이션_가이드.md))
- 재고 수량은 `InventoryService`로만 바꾼다. ([재고](<docs/재고 관련 주의사항.md>))
- 주문 `status`는 orders 도메인의 전이 함수로만 바꾸고, `paid → preparing → shipping → delivered`를 건너뛰거나 되돌리지 않는다. ([주문 상태](<docs/주문_상태_정리(최종).md>))
- 실패한 기존 테스트의 기대값은 고치지 않고 코드를 고치며, 바뀌는 동작은 새 테스트로 적는다. ([테스트](<docs/테스트 작성 팁.md>))
- 금액은 `@grabmarket/shared`의 `Money`(정수 원)로만 다룬다. ([개발 가이드](docs/개발가이드.md))
- 현재 시각은 주입받은 `Clock`의 `now()`로만 읽고 `new Date()`를 직접 부르지 않는다. ([개발 가이드](docs/개발가이드.md))
- 도메인 객체를 응답 DTO로 바꾸는 일은 `web` 계층의 mapper에서만 한다. ([개발 가이드](docs/개발가이드.md))
- 의존성은 `apps/api/src/composition.ts`에서만 `new` 하고 생성자로 넘긴다. ([아키텍처](docs/architecture.md))
- 고객 ID는 세션에서만 읽고, 요청 본문·쿼리·경로의 값은 쓰지 않는다. ([보안](docs/보안체크리스트_v2.md))
- 남의 주문 번호로 들어오면 404로 답한다. ([보안](docs/보안체크리스트_v2.md))
- `.env`는 커밋하지 않는다. ([보안](docs/보안체크리스트_v2.md))
- 서버는 127.0.0.1에만 바인딩한다. ([보안](docs/보안체크리스트_v2.md))

## 더 보기

- 처음 띄우거나 시드 계정, npm 명령을 확인할 때는 [README](README.md)를 본다.
- 모듈 구조, 계층, import 방향, 시드 데이터를 확인할 때는 [아키텍처 개요](docs/architecture.md)를 본다.
- 금액, 시각, API 응답을 다룰 때는 [개발 가이드](docs/개발가이드.md)를 본다.
- DB 스키마를 바꿀 때는 [DB 마이그레이션 가이드](docs/DB_마이그레이션_가이드.md)를 본다.
- 재고를 바꾸는 코드를 만질 때는 [재고 관련 주의사항](<docs/재고 관련 주의사항.md>)을 본다.
- 주문 상태를 다룰 때는 [주문 상태 정리](<docs/주문_상태_정리(최종).md>)를 본다.
- 테스트를 쓰거나 고칠 때는 [테스트 작성 팁](<docs/테스트 작성 팁.md>)을 본다.
- 인증, 권한, 고객 데이터를 다룰 때는 [보안 체크리스트](docs/보안체크리스트_v2.md)를 본다.
- 팀에 처음 합류했을 때는 [온보딩](docs/온보딩.md)을 본다.

## 작업물
- 작업하면서 나오는 중간 결과물 · 기록 · 아티팩트(조사 메모, 계획, 인계 메모 등)는 .work/ 아래에 저장한다.
- .work/는 .gitignore에 넣어 git에 올리지 않는다.
