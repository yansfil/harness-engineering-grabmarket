# 그랩마켓

가상의 쇼핑몰 "그랩마켓"입니다.
API 서버(Express 5)와 웹(React + Vite)이 한 레포의 npm workspaces로 묶여 있습니다.
구조와 서버 모듈은 [아키텍처 개요](docs/architecture.md)에, 그 밖의 개발 문서는 [`docs/`](docs/)에 있습니다.

## 쓰는 사람 (세 역할)

| 역할 | 하는 일 | 화면 |
| --- | --- | --- |
| 고객 | 상품을 찾아 장바구니에 담고 주문하고, 주문 · 배송을 확인하고, 포인트 · 쿠폰을 쓰고, 반품 · 교환을 신청하고, 리뷰를 쓰고, 1:1 문의를 남김 | 홈, 카테고리, 검색, 기획전, 상품 상세(리뷰 탭), 장바구니, 주문서, 내 주문 · 배송 추적, 포인트, 쿠폰, 반품 · 교환, 알림, 내 리뷰, 1:1 문의 |
| 운영자 | 주문 · 재고 · 정산 · 쿠폰 · 포인트 · 배송 · 반품을 관리하고 알림 대기열과 배치를 돌림. 상담원 화면도 열 수 있음 | `/admin` 아래 화면 |
| 상담원 | 고객 문의에 답하고, 문의 상세에서 고객 · 주문 · 결제사 거래 · 송장 · 보낸 알림을 한 화면에서 보고, 리뷰 신고를 처리함. 고객 연락처까지 볼 수 있음 | 문의함, 문의 상세, 답변 템플릿, 리뷰 신고 처리 |

- 상담원은 운영자와 다른 역할입니다. 정산 · 쿠폰 발행 · 배치는 상담원에게 403입니다.
- 개발 모드(`npm run dev`)에서만 바깥 시스템 콘솔 `/_partners`가 열립니다. 결제사 거래, 택배사 송장, 알림 발신함을 보고, 결제 취소와 웹훅 다시 보내기를 눌러 볼 수 있습니다.
- 알림은 알림톡 · 문자 · 운영 알림으로 갑니다. 메일은 없습니다.

### 시드 계정

`npm run db:reset`으로 채우는 계정입니다. 로그인 화면에도 적혀 있습니다.

| 역할 | 이메일 | 비밀번호 |
| --- | --- | --- |
| 고객 1 | `customer1@grabmarket.test` | `grab1234!` |
| 고객 2 | `customer2@grabmarket.test` | `grab1234!` |
| 상담원 | `agent@grabmarket.test` | `agent1234!` |
| 운영자 | `admin@grabmarket.test` | `admin1234!` |

## 명령

| 명령 | 하는 일 |
| --- | --- |
| `npm run setup` | Node 확인, 의존성 설치, DB와 `.env` 준비, 강의 이슈를 내 GitHub 레포에 올리기. 이미 된 단계는 건너뛰므로 여러 번 해도 됩니다 |
| `npm run setup -- part2` | 그 파트를 시작하는 상태로 맞춤. 지금 작업은 커밋으로 남겨 두고 파일 · DB · 이슈를 강의 상태와 같게 함 |
| `npm run dev` | API(127.0.0.1:3001)와 웹(127.0.0.1:5173) 개발 서버. API가 떴는지는 http://127.0.0.1:3001/api/health 로 확인. 끌 때는 Ctrl+C |
| `npm test` | 테스트만 |
| `npm run verify` | 타입 검사, lint, 테스트, 빌드 |
| `npm run ci` | 커밋한 것만 꺼내 타입 · lint · 테스트 · 빌드를 돌림. PR이 받을 검사와 같음 |
| `npm run db:reset` | DB를 지우고 마이그레이션과 시드로 다시 채움. 누가 돌려도 같은 데이터 |
| `npm run gen` | `packages/contracts`에서 OpenAPI 문서와 타입 파일을 다시 만듦. 다시 돌려도 같은 파일 |
| `npm run orders:simulate` | 몇 초마다 새 주문을 만듦. Ctrl+C로 멈춤 |
| `npm run inquiries:simulate` | 몇 분마다 새 1:1 문의를 만듦. Ctrl+C로 멈춤 |
| `npm run mcp:db` | 읽기 전용 DB MCP 서버(stdio). 도구는 테이블 목록, 테이블 구조, SELECT 셋뿐 |
| `npm run mcp:inquiries` | 고객 문의 MCP 서버(stdio). 도구는 새 문의 목록과 답변 초안 저장 둘뿐이고, 고객에게 답변을 보내는 도구는 없음 |

포트와 DB 위치는 환경 변수 `API_PORT`, `WEB_PORT`, `DATABASE_PATH`로 바꿉니다(루트 `.env`, 셸 값이 우선).
작업 폴더(worktree)를 나눠 여럿을 함께 띄울 때는 폴더마다 다른 값을 줍니다.

## 이슈 백로그

할 일은 이 레포의 GitHub 이슈에 있습니다. 처음 `npm run setup`이 강의 이슈 36개를 GM-001부터 차례로 올립니다(빈 레포면 #1이 GM-001).
이슈 본문에는 요청한 사람의 글과 완료 기준이 있고, 끝에 고칠 곳과 먼저 끝나야 하는 이슈가 적혀 있습니다.
라벨은 종류(feature, tech-debt, ops, policy, cs-report), 크기(`size:S` ~ `size:XL`), 출처(`from:고객센터` 등)이고, 사람이 정해야 해서 멈춰야 하는 이슈에는 `needs-decision`이 붙습니다.
이슈는 GitHub 화면이나 `gh issue list`, `gh issue view <번호>`로 봅니다.

## 파트 시작 상태로 맞추기

`npm run setup -- part2`는 Part 2를 시작하는 강사 상태로 이 레포를 맞춥니다. 파트를 시작할 때나, 앞 파트를 끝내지 못했을 때 씁니다.

1. 바뀐 파일이 있으면 지금 브랜치에 커밋해 둡니다. 이전 작업은 `git log`에 남습니다.
2. 강의 레포의 `part2`를 받아 파일을 그 상태와 똑같이 바꾸고 커밋 하나로 남깁니다. `.env`, DB 파일처럼 git이 무시하는 파일은 그대로 둡니다.
3. 의존성을 맞추고 DB를 시드 상태로 다시 채웁니다.
4. GitHub 이슈를 그 시점 강사 이슈와 같게 맞춥니다. 끝난 이슈는 닫고, 강사가 만든 이슈는 만들고, 내가 따로 만든 이슈는 지우지 않고 닫아 둡니다.

몇 번 실행해도 같은 결과입니다. 아직 공개되지 않은 파트면 아무것도 바꾸지 않고 멈춥니다.

## 시작 전 준비

### 1. 필요한 것

| 프로그램 | 확인 명령 | 설치 |
| --- | --- | --- |
| Node 22.18 이상 (24 권장) | `node --version` → `v22.18` 이상 | https://nodejs.org/ko/download |
| git | `git --version` | https://git-scm.com/downloads |
| GitHub 계정과 GitHub CLI | `gh --version` | Mac: `brew install gh`, 다른 OS: https://cli.github.com |
| Claude Code 최신 버전 | `claude --version` | https://code.claude.com/docs/ko/setup |

Node가 18·20처럼 낮으면 위 링크에서 LTS를 받아 설치하면 됩니다. Node 22에서는 DB를 쓸 때 `SQLite is an experimental feature` 경고가 한 줄 보이는데 무시해도 됩니다. 다른 일 때문에 옛 Node를 남겨야 하면 nvm(Windows는 nvm-windows) 같은 버전 관리 도구로 이 레포에서만 새 Node를 쓰세요.
Claude Code는 최신 버전으로 설치하고, 이미 깔려 있으면 `claude update`로 올려 두세요.
Windows에서 관리자 권한이 없으면 Node 다운로드 페이지에서 Windows 바이너리 .zip(x64)을 받아 `C:\Users\<이름>\node` 같은 곳에 풀고, "계정의 환경 변수 편집"에서 그 폴더를 사용자 Path 맨 위에 넣은 뒤 터미널을 새로 엽니다.
Windows에서는 npm 대신 Claude Code 공식 설치 명령(PowerShell `irm https://claude.ai/install.ps1 | iex`)을 권합니다.

#### Windows: 어느 터미널에서 하나요

PowerShell(Windows Terminal)을 권합니다. Git Bash나 명령 프롬프트(cmd)에서 해도 같은 Node·Claude Code를 쓰므로 똑같이 됩니다.
PowerShell에서 `npm`이 「npm.ps1 파일을 로드할 수 없습니다」(PSSecurityException)로 막히면, 그 창에서 `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`를 한 번 실행한 뒤 다시 합니다. 관리자 권한은 필요 없습니다.
회사 정책 때문에 이 명령도 막히면 `npm` 대신 `npm.cmd`로 하거나(예: `npm.cmd run setup`) 명령 프롬프트(cmd)에서 합니다.
WSL은 터미널이 아니라 Windows 안의 별도 리눅스라서, WSL로 하려면 처음부터 끝까지 WSL 안에서 합니다.

- WSL 안에 Node 22.18 이상, git, Claude Code를 따로 설치합니다. Windows에 깔린 것은 WSL에서 쓰지 않습니다.
- WSL의 내 폴더에서 받습니다(`cd ~` 뒤 `git clone`). `/mnt/c/...` 같은 Windows 드라이브에 받으면 설치와 테스트가 아주 느립니다.
- `npm run setup`과 `npm run claude`도 같은 WSL 창에서 실행합니다. Windows에서 받고 WSL에서 실행하는 식으로 섞지 않습니다.
- 첫 로그인 때 브라우저가 저절로 열리지 않으면, 화면에 나온 주소를 Windows 브라우저에 붙여 넣습니다.
- `npm run dev`로 띄운 쇼핑몰은 Windows 브라우저에서도 같은 주소로 엽니다.
- `/harness-check`의 프로젝트 후보는 WSL 안에서 Claude Code를 쓴 기록에서 나옵니다. Windows 쪽 프로젝트를 점검하려면 경로를 직접 적습니다.

### 2. 받고 준비하기

강의 레포 GitHub 화면에서 **Use this template → Create a new repository**로 내 레포를 만듭니다(비공개로 만들어도 됩니다). 그다음 내 레포를 받아 준비합니다.

```bash
gh auth login
git clone <내 레포 주소> grabmarket
cd grabmarket
npm run setup
```

`npm run setup`은 Node → claude 명령 → 의존성(없으면 `npm ci`) → DB(없으면 만들고 시드) → `.env`(없으면 `.env.example`에서 복사) → GitHub 이슈(없는 강의 이슈만 올림)까지 준비하고 결과를 단계마다 보여 줍니다.
이미 된 단계는 건너뛰므로 여러 번 실행해도 됩니다.
실패하면 멈춘 단계 이름, 이유, 할 일이 나옵니다.
Mac·Windows(PowerShell, Git Bash, WSL) 모두 같은 명령입니다.

### 3. Claude Code로 열기

```bash
npm run claude
```

Mac·Windows 모두 같은 명령입니다.
Claude Code는 전용 설정 폴더 `~/.claude-workshop`(Windows는 `C:\Users\<이름>\.claude-workshop`)로 뜹니다.
처음이면 로그인 화면이 나오고, 이 폴더를 믿을지 묻습니다. "Yes, I trust this folder"를 고릅니다.
원래 `~/.claude` 설정과 로그인은 바뀌지 않고, 내 평소 지침·Skill·권한 설정이 여기에 섞이지 않습니다.
레포를 홈 폴더 아래에 받아도 레포 바깥 폴더의 CLAUDE.md(예: `~/.claude/CLAUDE.md`)는 읽지 않게 막아 두어, 이 레포의 지침만 읽힙니다.
이 폴더는 레포 밖에 있어서 브랜치를 바꾸거나 다시 clone해도 전용 로그인이 남습니다.
`npm run claude -- --continue`처럼 `--` 뒤에 붙인 옵션은 claude에 그대로 넘어갑니다.
그냥 `claude`로 열면 평소 계정과 설정으로 뜨니, 이 레포에서 쓸 때는 꼭 `npm run claude`로 엽니다.
전용 계정을 처음 상태로 돌리려면 `npm run claude:reset`을 실행합니다. 전용 계정만 로그아웃하고 `~/.claude-workshop`을 지운 뒤, 다음 `npm run claude`에서 로그인부터 다시 나옵니다.
작업이 꼬였으면 `npm run setup -- part1`처럼 지금 파트의 시작 상태로 다시 맞춥니다.

`npm run claude`는 띄우기 전에 도구 두 가지를 전용 설정 폴더에 설치합니다. 레포에는 하네스가 없습니다. `CLAUDE.md`는 없고, `.claude/settings.json`은 빈 파일(`{}`)로 자리만 잡아 두었습니다.

- 관찰 Hook(InstructionsLoaded, `~/.claude-workshop/settings.json`): Claude Code가 어떤 지침 파일을 읽었는지 레포 안 `.observer/`(git이 무시함)에 남깁니다. 세션 뷰어(`npm run viewer`)가 이 기록으로 요청마다 어떤 지침이 새로 읽혔는지 보여 줍니다. 원본은 `tools/observer/hooks/`에 있습니다.
- 하네스 점검 스킬(`~/.claude-workshop/skills/harness-check`): `/harness-check`를 입력하면 점검할 프로젝트(평소 일하는 레포 또는 이 레포)를 고른 뒤, 그 프로젝트와 Claude Code 설정을 읽기만 해서 빈 곳과 손볼 곳을 지도로 보여 줍니다. 결과는 `~/.harness-check/`에 남습니다. 원본은 `tools/workshop/`에 있습니다.

그랩마켓 쇼핑몰은 레포 폴더에서 `npm run dev`로 띄웁니다.
브라우저에서 http://127.0.0.1:5173 을 열면 쇼핑몰이 나오고, 로그인 계정은 위의 [시드 계정](#시드-계정)입니다.
API(127.0.0.1:3001)는 `/api/` 아래 주소만 답하므로 루트 주소는 404가 정상입니다. 떴는지는 http://127.0.0.1:3001/api/health 가 `{"status":"ok"}`를 돌려주는지로 봅니다.

`npm run orders:simulate`는 몇 초마다 새 주문을, `npm run inquiries:simulate`는 몇 분마다 새 1:1 문의를 만듭니다.

### 다 쓴 뒤 정리

다 쓰고 나면 레포 폴더에서 `npm run claude:reset`을 실행해 전용 계정을 로그아웃하고 `~/.claude-workshop`(Windows는 `C:\Users\<이름>\.claude-workshop`)을 지운 뒤, 레포 폴더를 지우면 됩니다.
원래 `~/.claude`와 평소 로그인은 그대로입니다.
지우기 전에 세션 기록을 HTML 한 파일로 남기려면 레포 폴더에서 다음을 실행합니다.

```bash
npm run viewer -- --export exports
```

`exports/index.html`이 생깁니다.
