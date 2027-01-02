# 아키텍처 개요

> 플랫폼팀 · 2022 작성 · 이후 조금씩 고침

그랩마켓은 가상의 교육용 쇼핑몰입니다.
API 서버(Express 5)와 웹(React+Vite)이 한 레포의 npm workspaces로 묶여 있습니다.

## 폴더

| 폴더 | 내용 |
| --- | --- |
| `apps/api` | Express 5 API. `src/main.ts`가 진입점, `src/composition.ts`가 조립 파일 |
| `apps/web` | React+Vite 웹. Tailwind 토큰은 `src/styles.css`, 화면 경로는 `src/router.tsx` |
| `packages/contracts` | API 요청·응답 zod 스키마와 경로 상수(`ROUTES`, `ENDPOINTS`). `generated/`의 OpenAPI 문서와 타입 파일은 여기서 만든 생성물 |
| `packages/db` | node:sqlite 연결, 번호 마이그레이션(`migrations/`), 테스트용 메모리 DB |
| `packages/shared` | `Money`(정수 원), `Clock`(시간 주입) |
| `tools` | 관찰 도구 |
| `tests` | API 통합 테스트(supertest) |
| `docs` | 이 문서와 옛 사내 위키에서 옮겨 온 개발 문서 |

## 요청이 지나가는 길

```
브라우저 ──/api──▶ Vite 프록시 ──▶ Express (127.0.0.1)
                                     │
             web(controller·mapper) ─▶ application(service) ─▶ domain
                                                                 ▲
                                               infra(repository) ┘
```

새 방식 모듈은 모듈마다 아래 네 계층을 둡니다.
옛 방식 모듈은 이 모양을 따르지 않는 곳이 있고, 어느 모듈이 어느 방식인지는 아래 [서버 모듈](#서버-모듈)에 있습니다.

| 계층 | 하는 일 | import해도 되는 것 |
| --- | --- | --- |
| `web` | 라우트 등록, 요청 검사(contracts의 zod), 도메인 → 응답 DTO 변환(mapper) | 같은 모듈의 application, contracts |
| `application` | 유스케이스(service). 트랜잭션 경계 | 같은 모듈의 domain, 다른 모듈의 application |
| `domain` | 엔터티, 규칙, 상태 전이 함수, repository 인터페이스 | shared(Money·Clock)만 |
| `infra` | repository 구현(SQL) | 같은 모듈의 domain, db |

화살표는 import 방향입니다.
`web`이 `infra`를 직접 부르거나, `domain`이 `infra`·`web`을 부르면 방향을 어긴 것입니다.

## 서버 모듈

API 모듈은 18개와 `legacy`입니다.

| 방식 | 모듈 | 특징 |
| --- | --- | --- |
| 새 방식 (4계층) | `auth`, `catalog`, `checkout`, `events`, `inventory`, `orders`, `shared`, `partners`, `support`, `reviews`, `mcp` | `any` 0개, 요청과 응답은 `packages/contracts`의 zod 스키마, 통합 테스트는 `tests/` |
| 옛 방식 | `batch`, `coupons`, `delivery`, `notifications`, `points`, `returns`, `settlement`, `legacy` | 모듈마다 `any`가 많고, `legacy/legacyUtils.ts`(1,339줄)를 62개 파일이 가져다 씀 |

`checkout`은 새 방식 모듈이지만 계층이 둘(web, application)뿐인 작은 모듈입니다.

| 모듈 | 하는 일 |
| --- | --- |
| `auth` | 로그인, 세션, 역할(고객 · 상담원 · 운영자) 확인 |
| `catalog` | 상품, 카테고리, 검색, 검색어 제안, 상품 소개 |
| `checkout` | 주문서 견적과 결제 접수, 주문 부가 정보(결제 내역) |
| `events` | 기획전 4개(코드 데이터) |
| `inventory` | 재고 수량과 변경 이력, 운영자 재고 화면 |
| `orders` | 주문, 상태 전이, 취소, 배송비 규칙, 운영자 주문 관리 |
| `shared` | 도메인 오류, 세션 사용자, 트랜잭션 경계(unit of work), 공통 컨트롤러와 오류 처리 |
| `partners` | 바깥 시스템 흉내: 가짜 결제사(승인 · 취소 · 부분 취소 · 웹훅), 택배사(송장 · 추적 · 배송 완료 웹훅), 알림 채널(알림톡 · 문자 · 운영 알림), 제휴 포인트. 개발 모드에서만 `/_partners` 콘솔이 열림 |
| `support` | 고객 1:1 문의, 상담원 문의함, 답변 템플릿, 리뷰 신고 처리. 문의 상세에서 주문 · 결제사 거래 · 송장 · 보낸 알림을 함께 봄 |
| `reviews` | 배송 완료한 주문 줄에만 쓰는 리뷰, 평점(숨김 · 삭제를 따라 다시 계산) |
| `batch` | 배치 작업과 실행기, 스케줄러 |
| `coupons` | 쿠폰 발행, 받기, 사용, 정책 |
| `delivery` | 배송 정보, 송장 추적, 배송지 변경, 내 배송 목록 |
| `mcp` | 상담원용 MCP endpoint(`/mcp`, 서버 이름 `grabmarket-cs`). 문의 · 택배 · 보낸 알림을 읽기만 함. 개발 모드에서만 열림 |
| `notifications` | 알림 대기열, 발송 작업자, 알림 설정, 알림 문구 |
| `points` | 포인트 적립 · 사용 · 반환 · 소멸, 캠페인, 결제 직전 제휴 포인트 확인 |
| `returns` | 반품 · 교환, 재고 복구, 교환 배송 |
| `settlement` | 정산(일별 · 월별 · 내역 · 지급 · 결제) |
| `legacy` | 옛 운영 시스템에서 옮겨 온 공용 함수(`legacyUtils.ts`), 부트스트랩, 시드, 계정 요약, 주문 훅 |

### 두 방식이 섞인 내력

이 레포는 처음에는 모든 모듈이 옛 방식이었습니다.
어느 시점부터 새로 만드는 영역만 4계층으로 만들기 시작했습니다.
옛 영역은 「고칠 곳만 고치고 스타일은 그대로 둔다」는 규칙으로 유지해 왔습니다.

그래서 지금도 한 레포 안에 두 가지 모양이 함께 있습니다.

## 조립

`apps/api/src/composition.ts` 한 곳에서 repository → service → controller 순서로 만들고 생성자로 넘깁니다.
다른 파일에서는 의존성을 직접 `new` 하지 않습니다.
테스트는 같은 `composeApp`에 메모리 DB(`createTestDatabase()`)와 고정 시계(`FixedClock`)를 넘깁니다.

## 데이터

SQLite 파일은 `data/` 아래에 있고 git에 올리지 않습니다.
스키마는 `packages/db/migrations/NNNN_이름.sql`이 정하고, 서버가 뜰 때 아직 적용하지 않은 번호만 적용합니다.
서버는 loopback(127.0.0.1)에만 바인딩합니다.

## 환경 변수

키 목록과 기본값은 `apps/api/src/config.ts`의 `ENV_REGISTRY` 한 곳에 있고, `.env.example`이 같은 키를 보입니다.

## 기획전

기획전 4개는 DB가 아니라 `apps/api/src/events/infra/event-data.ts` 안의 코드 데이터입니다.
상품은 기본 상품 key와 변형 이름으로 가리키고, 이름·가격·재고는 상품 저장소가 줍니다.
기간은 화면에 보이는 글자이고 진행 중인지는 계산하지 않습니다.
배너 사진은 `apps/web/public/images/events/banner-<slug>.webp`입니다.

## 시드와 교육용 계정

시드는 기준 시각 하나와 고정 난수로 만듭니다. 기준 시각은 `db:reset`을 돌린 시각에서 정하며, 지금보다 미래가 아닌 가장 가까운 한국 시각 오전 9시(00:00Z)입니다.
그래서 데이터는 늘 「오늘 아침까지의 기록」이고, 건수 · 상태 · 사람 · 금액은 누가 언제 돌려도 같으며 날짜만 돌린 날을 따라갑니다.
끝에 보여 주는 시드 해시는 날짜까지 담으므로, 같은 기준 시각(같은 날 오전 9시 이후)에 돌렸을 때 같으면 같은 데이터입니다.

| 데이터 | 규모 |
| --- | --- |
| 계정 | 운영자 1명, 상담원 1명, 로그인 고객 2명, 주문만 가진 고객 200명 |
| 상품 | 120개(기본 상품 40개 × 변형), 이미지는 변형마다 한 장씩 `apps/web/public/images/products/<key>-<변형 순번>.webp` 120장 |
| 재고 | 일부 품절, 5개 이하, 안전재고 미만 |
| 주문 | 180일에 걸친 약 5,000건, 같은 시각에 들어온 묶음 포함 |
| 결제사 거래 | 주문과 짝을 이루는 약 5,000건 |
| 1:1 문의 | 약 300건(답변 완료가 대부분이고 새 문의 · 답변 중이 섞임), 답변 템플릿 8개 |
| 리뷰 | 약 3,000건 |

로그인 화면에 적어 두는 교육용 계정입니다.

| 역할 | 이메일 | 비밀번호 |
| --- | --- | --- |
| 고객 1 | `customer1@grabmarket.test` | `grab1234!` |
| 고객 2 | `customer2@grabmarket.test` | `grab1234!` |
| 상담원 | `agent@grabmarket.test` | `agent1234!` |
| 운영자 | `admin@grabmarket.test` | `admin1234!` |
