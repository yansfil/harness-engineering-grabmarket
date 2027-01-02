// 스캔이 확실하다고 판정하는 안티패턴은 실습 앞뒤 결과를 같은 기준으로 비교하는 바탕이라, 작은 가짜 레포로 고정해 둔다.
import { afterAll, describe, expect, test } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { scan } from "./scan.mjs";
import { loadChecklist } from "./checklist.mjs";
import { diagnose, findPrevious, merge, pickTop } from "./report.mjs";

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "harness-check-"));
afterAll(() => fs.rmSync(temp, { recursive: true, force: true }));

function makeRepo(name, files) {
  const root = path.join(temp, name);
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), content);
  }
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: root, stdio: "ignore" });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-q", "--no-verify", "-m", "init");
  return root;
}

function makeConfig(name, files = {}) {
  const dir = path.join(temp, name);
  fs.mkdirSync(dir, { recursive: true });
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), content);
  }
  return dir;
}

// 셸 환경 변수(CLAUDE_CODE_SUBAGENT_MODEL 등)가 결과를 바꾸지 않게 빈 env로 돌린다.
const run = (repo, config, sessions = "no") => scan({ repo, config, sessions, pain: "", outRoot: path.join(temp, "out"), env: {} });
const results = async (name, files, config = {}) => (await run(makeRepo(name, files), makeConfig(`${name}-config`, config))).facts.results;
const gitIn = (root, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: root, stdio: "ignore" });
const addRemote = (root) => gitIn(root, "remote", "add", "origin", "https://example.com/team/repo.git");
const commitAs = (root, name) => execFileSync("git", ["-c", `user.name=${name}`, "-c", `user.email=${name}@example.com`, "-c", "commit.gpgsign=false", "commit", "-q", "--allow-empty", "--no-verify", "-m", name], { cwd: root, stdio: "ignore" });

describe("잘못 쓴 하네스", () => {
  const repo = makeRepo("messy", {
    "CLAUDE.md": ["# 레포", "@docs/missing.md", "테스트는 `npm run nope`", ".env는 읽지 마", ...Array.from({ length: 210 }, (_, i) => `줄 ${i}`)].join("\n"),
    "package.json": JSON.stringify({ scripts: { test: "vitest" } }),
    ".env": "SECRET=1\n",
    ".claude/settings.json": JSON.stringify({
      permissions: { allow: ["Bash(*)", "mcp__db"], defaultMode: "bypassPermissions" },
      hooks: { Stop: [{ hooks: [{ type: "command", command: "node .claude/hooks/stop.mjs" }] }] },
    }),
    ".claude/hooks/stop.mjs": "process.exit(2);\n",
    ".claude/rules/api.md": "---\npaths:\n  - apps/api/**\n---\n규칙\n",
    ".claude/skills/report/SKILL.md": "---\nname: report\ndescription: 짧음\n---\n본문\n",
    ".github/workflows/ci.yml": "jobs:\n  t:\n    steps:\n      - run: npm test\n        continue-on-error: true\n",
  });
  const config = makeConfig("messy-config", { "skills/report/SKILL.md": "---\nname: report\ndescription: 주문 리포트를 만든다. 리포트가 필요할 때 쓴다.\n---\n" });

  test("확실한 안티패턴은 걸림으로 잡는다", async () => {
    const { facts } = await run(repo, config);
    const result = (id) => facts.results[id].result;
    for (const id of ["a-claude-long", "a-stale-ref", "a-allow-wide", "a-mcp-allow-all", "a-bypass", "a-rules-dead", "a-secret-committed", "a-skill-desc", "a-skill-dup", "a-ci-bypass"]) {
      expect([id, result(id)]).toEqual([id, "걸림"]);
    }
    expect(result("a-stop-loop")).toBe("의심");
    // 지침의 「.env는 읽지 마」를 막는 규칙이 없다. 정말 금지하는 문장인지는 담당이 확정한다.
    expect(result("a-ask-only")).toBe("의심");
    expect(result("perm-deny")).toBe("없음");
    expect(result("verify-cmd")).toBe("일부");
    // 의심으로 남은 항목과 읽어야 정할 항목은 점검 담당에게 넘어가고, 담당은 셋을 넘지 않는다.
    const waiting = Object.values(facts.waiting).flat();
    expect(waiting).toContain("a-stop-loop");
    expect(waiting).toContain("a-ask-only");
    expect(waiting).toContain("flow-spec");
    expect(Object.keys(facts.waiting).length).toBeLessThanOrEqual(3);
  });
});

describe("잘 쓴 하네스", () => {
  const repo = makeRepo("tidy", {
    "CLAUDE.md": "# 레포\n검증은 `npm test`\n",
    "package.json": JSON.stringify({ scripts: { test: "vitest" } }),
    "apps/api/index.ts": "export {};\n",
    ".gitignore": ".env\n",
    ".env": "SECRET=1\n",
    ".claude/settings.json": JSON.stringify({
      permissions: { allow: ["Bash(npm test)", "mcp__db__query"], deny: ["Read(./.env*)"], ask: ["Bash(git push *)"] },
      hooks: { Stop: [{ hooks: [{ type: "command", command: "node .claude/hooks/stop.mjs" }] }] },
    }),
    ".claude/hooks/stop.mjs": "const input = JSON.parse(process.argv[2] ?? '{}'); if (input.stop_hook_active) process.exit(0); process.exit(2);\n",
    ".claude/rules/api.md": "---\npaths:\n  - apps/api/**\n---\n규칙\n",
  });
  // 여럿이 쓰는 레포여야 팀 칸(막는 규칙 커밋)을 본다.
  addRemote(repo);
  commitAs(repo, "other");
  const config = makeConfig("tidy-config", { "settings.json": JSON.stringify({ env: { CLAUDE_CODE_ENABLE_TELEMETRY: "1", OTEL_METRICS_EXPORTER: "otlp" } }) });

  test("같은 항목이 괜찮거나 있음으로 나온다", async () => {
    const { facts } = await run(repo, config);
    const result = (id) => facts.results[id].result;
    for (const id of ["a-claude-long", "a-stale-ref", "a-allow-wide", "a-ask-only", "a-mcp-allow-all", "a-bypass", "a-rules-dead", "a-secret-committed", "a-stop-loop"]) {
      expect([id, result(id)]).toEqual([id, "깨끗"]);
    }
    for (const id of ["guide-root", "guide-scoped", "perm-deny", "perm-shared", "verify-cmd", "verify-hook-stop"]) {
      expect([id, result(id)]).toEqual([id, "있음"]);
    }
    // 내 설정에서만 켠 작업 기록은 팀 전체가 아니라서 절반이다.
    expect(facts.results["ops-record"].evidence).toContain("사용자 설정 env.CLAUDE_CODE_ENABLE_TELEMETRY, 내보낼 곳 있음");
  });
});

describe("여러 에이전트의 지침", () => {
  test("다른 에이전트의 흔적이 없으면 보지 않는다", async () => {
    const r = await results("agents-none", { "CLAUDE.md": "# 레포\n", ".claude/rules/api.md": "규칙\n" });
    expect([r["guide-agents"].result, r["a-claude-only"].result]).toEqual(["해당없음", "해당없음"]);
  });

  test("CLAUDE.md가 AGENTS.md를 가져오면 있음, 둘을 따로 두면 일부", async () => {
    expect((await results("agents-import", { "CLAUDE.md": "@AGENTS.md\n", "AGENTS.md": "# 공통\n" }))["guide-agents"].result).toBe("있음");
    expect((await results("agents-split", { "CLAUDE.md": "# 따로\n", "AGENTS.md": "# 공통\n" }))["guide-agents"].result).toBe("일부");
  });

  test("CLAUDE.md 없이 AGENTS.md만 있으면 Claude Code도 읽고, 읽기를 꺼 두었으면 일부", async () => {
    const only = await results("agents-only", { "AGENTS.md": "# 공통\n" });
    expect([only["guide-root"].result, only["guide-agents"].result]).toEqual(["있음", "있음"]);
    const off = await results("agents-off", { "AGENTS.md": "# 공통\n" }, { "settings.json": JSON.stringify({ pluginConfigs: { "cc-plugin-agents-md@builtin": { options: { instructionFiles: "claude-md" } } } }) });
    expect([off["guide-root"].result, off["guide-agents"].result]).toEqual(["일부", "일부"]);
  });

  test("여러 에이전트를 쓰는데 규칙을 .claude/rules에 두면 의심", async () => {
    const r = await results("agents-rules", { "CLAUDE.md": "@AGENTS.md\n", "AGENTS.md": "# 공통\n", ".claude/rules/api.md": "규칙\n" });
    expect(r["a-claude-only"]).toMatchObject({ result: "의심", evidence: [".claude/rules/api.md: Claude Code만 읽음"] });
  });
});

describe("위험한 곳", () => {
  const files = {
    "package.json": JSON.stringify({ scripts: { "db:reset": "node reset.mjs", "claude:reset": "node account.mjs", deploy: "vercel deploy" } }),
    "packages/db/migrations/0001_init.sql": "",
    ".env.example": "# DATABASE_PATH=data/app.sqlite\n",
  };

  test("위험한 곳도 비밀 파일도 없는 레포는 감점하지 않는다", async () => {
    const r = await results("risky-none", { "src/main.ts": "" });
    expect([r["perm-risky"].result, r["perm-deny"].result, r["perm-shared"].result]).toEqual(["해당없음", "해당없음", "해당없음"]);
  });

  test("찾은 곳마다 묻거나 막는 장치가 있어야 있음이다", async () => {
    const partly = await results("risky-part", { ...files, ".claude/settings.json": JSON.stringify({ permissions: { ask: ["Edit(packages/db/migrations/**)", "Bash(npm run db:reset)"] } }) });
    expect(partly["perm-risky"].result).toBe("일부");
    expect(partly["perm-risky"].evidence).toEqual(expect.arrayContaining(["로컬 DB 파일 (data/app.sqlite): 그냥 실행됨", "DB 초기화 명령 (npm run db:reset): 묻거나 막음", "배포 · 공개 (npm run deploy): 그냥 실행됨"]));
    const all = await results("risky-all", {
      ...files,
      ".claude/settings.json": JSON.stringify({ permissions: { ask: ["Edit(packages/db/migrations/**)", "Bash(npm run db:reset)", "Bash(npm run deploy)"], deny: ["Edit(data/*.sqlite)"] } }),
    });
    expect(all["perm-risky"].result).toBe("있음");
  });

  test("원격이 있으면 push도 위험한 곳이고, allow에 넣으면 손볼 곳이다", async () => {
    const root = makeRepo("risky-push", { "src/main.ts": "", ".claude/settings.json": JSON.stringify({ permissions: { allow: ["Bash(git push:*)"] } }) });
    addRemote(root);
    const r = (await run(root, makeConfig("risky-push-config"))).facts.results;
    expect(r["perm-risky"]).toMatchObject({ result: "없음", evidence: ["원격에 올리기 (git push): 그냥 실행됨"] });
    expect(r["a-allow-wide"].result).toBe("걸림");
  });
});

describe("사람 승인", () => {
  const files = { "CLAUDE.md": "# 레포\n", "packages/db/migrations/0001.sql": "" };
  const teamRepo = (name, extra) => {
    const root = makeRepo(name, { ...files, ...extra });
    addRemote(root);
    commitAs(root, "other");
    return root;
  };
  const owner = async (root) => (await run(root, makeConfig(`${path.basename(root)}-config`))).facts.results["team-owner"].result;

  test("혼자 쓰는 레포는 보지 않는다", async () => {
    const solo = makeRepo("owner-solo", files);
    addRemote(solo);
    expect(await owner(solo)).toBe("해당없음");
  });

  test("전체 한 줄은 일부, 하네스 파일과 마이그레이션을 사람에게 걸면 있음", async () => {
    expect(await owner(teamRepo("owner-none", {}))).toBe("없음");
    expect(await owner(teamRepo("owner-star", { ".github/CODEOWNERS": "* @lead\n" }))).toBe("일부");
    expect(await owner(teamRepo("owner-exact", { ".github/CODEOWNERS": "* @lead\nCLAUDE.md @lead\n/packages/db/migrations/ @dba\n" }))).toBe("있음");
  });
});

describe("이슈", () => {
  test("이슈 폴더가 있으면 에이전트가 읽을 수 있고, 양식 파일이 있어야 양식이 있다", async () => {
    const folder = await results("issues-folder", { "issues/GM-001.md": "# 이슈\n" });
    expect([folder["issue-read"].result, folder["issue-template"].result]).toEqual(["있음", "없음"]);
    const github = await results("issues-template", { ".github/ISSUE_TEMPLATE/task.md": "# 양식\n" });
    expect(github["issue-template"].result).toBe("있음");
  });
});

describe("서브에이전트 모델", () => {
  const reader = (model) => `---\nname: explorer\ndescription: 폴더를 읽고 요약한다\ntools: Read, Grep, Glob\nmodel: ${model}\n---\n본문\n`;

  test("읽기만 하는 담당을 비싼 모델로 돌리면 손볼 곳, 작은 모델이면 괜찮다", async () => {
    expect((await results("agent-none", { "src/a.ts": "" }))["a-agent-expensive"].result).toBe("해당없음");
    expect((await results("agent-opus", { ".claude/agents/explorer.md": reader("opus") }))["a-agent-expensive"].result).toBe("걸림");
    expect((await results("agent-haiku", { ".claude/agents/explorer.md": reader("haiku") }))["a-agent-expensive"].result).toBe("깨끗");
    const env = await results("agent-env", { "src/a.ts": "" }, { "settings.json": JSON.stringify({ env: { CLAUDE_CODE_SUBAGENT_MODEL: "claude-fable-5-2" } }) });
    expect(env["a-agent-expensive"].result).toBe("걸림");
  });

  test("기록을 읽어도 되면, 서브에이전트 실행 대부분이 비싼 모델일 때 의심", async () => {
    const root = makeRepo("agent-records", { "src/a.ts": "" });
    const config = makeConfig("agent-records-config");
    // git이 알려 주는 레포 경로(macOS 임시 폴더는 /private/var/..., Windows는 짧은 8.3 이름이 아닌 긴 이름)로 세션 폴더 이름을 만든다.
    const sessionDir = path.join(config, "projects", fs.realpathSync.native(root).replace(/[^a-zA-Z0-9]/g, "-"));
    fs.mkdirSync(path.join(sessionDir, "s1", "subagents"), { recursive: true });
    fs.writeFileSync(path.join(sessionDir, "s1.jsonl"), `${JSON.stringify({ type: "user", message: { content: "폴더 조사해 줘" } })}\n`);
    for (const [i, model] of ["claude-opus-5-5", "claude-opus-5-5", "claude-fable-5-2", "claude-opus-5-5", "claude-haiku-5-5"].entries()) {
      fs.writeFileSync(path.join(sessionDir, "s1", "subagents", `agent-${i}.jsonl`), `${JSON.stringify({ type: "user", message: { content: "x" } })}\n${JSON.stringify({ type: "assistant", message: { model, content: [] } })}\n`);
    }
    const { facts } = await run(root, config, "yes");
    expect(facts.results["a-agent-expensive"]).toMatchObject({ result: "의심", evidence: ["최근 30일 서브에이전트 실행 5번 중 4번이 opus · fable"] });
  });
});

describe("다 쓴 worktree", () => {
  const worktree = (root, name, ...extra) => gitIn(root, "worktree", "add", "-q", ...extra, path.join(temp, name), "-b", name);

  test("main에 합쳐진 worktree가 남아 있으면 손볼 곳", async () => {
    const root = makeRepo("wt-merged", { "src/a.ts": "" });
    worktree(root, "wt-merged-done");
    gitIn(path.join(temp, "wt-merged-done"), "commit", "-q", "--allow-empty", "--no-verify", "-m", "done");
    gitIn(root, "merge", "-q", "--no-ff", "--no-edit", "wt-merged-done");
    const r = (await run(root, makeConfig("wt-merged-config"))).facts.results;
    expect(r["a-worktree-stale"]).toMatchObject({ result: "걸림", evidence: [expect.stringContaining("main에 합쳐짐")] });
  });

  test("오래 손 안 댄 worktree는 지우는 장치가 없을 때만 의심", async () => {
    const make = (name, files) => {
      const root = makeRepo(name, files);
      worktree(root, `${name}-old`);
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "commit", "-q", "--allow-empty", "--no-verify", "-m", "old"], {
        cwd: path.join(temp, `${name}-old`),
        stdio: "ignore",
        env: { ...process.env, GIT_COMMITTER_DATE: "2020-01-01T00:00:00Z", GIT_AUTHOR_DATE: "2020-01-01T00:00:00Z" },
      });
      return root;
    };
    expect((await run(make("wt-old", { "src/a.ts": "" }), makeConfig("wt-old-config"))).facts.results["a-worktree-stale"].result).toBe("의심");
    const tidy = make("wt-tidy", { "package.json": JSON.stringify({ scripts: { "wt:clean": "git worktree prune" } }) });
    expect((await run(tidy, makeConfig("wt-tidy-config"))).facts.results["a-worktree-stale"].result).toBe("깨끗");
  });
});

describe("큰 파일", () => {
  const big = Array.from({ length: 1001 }, (_, i) => `export const v${i} = ${i};`).join("\n");

  test("1,000줄 넘는 코드 파일이 있으면 Read를 거르는 Hook이 있어야 있음", async () => {
    expect((await results("big-none", { "src/a.ts": "export {};\n" }))["code-bigfile"].result).toBe("해당없음");
    expect((await results("big-open", { "src/legacy.ts": big }))["code-bigfile"]).toMatchObject({ result: "없음", evidence: ["src/legacy.ts 1001줄"] });
    expect((await results("big-newline", { "src/legacy.ts": `${big}\n` }))["code-bigfile"].evidence).toEqual(["src/legacy.ts 1001줄"]);
    const guarded = await results("big-guard", {
      "src/legacy.ts": big,
      ".claude/settings.json": JSON.stringify({ hooks: { PreToolUse: [{ matcher: "Read", hooks: [{ type: "command", command: "node .claude/hooks/big.mjs" }] }] } }),
      ".claude/hooks/big.mjs": "process.exit(0);\n",
    });
    expect(guarded["code-bigfile"].result).toBe("있음");
  });
});

describe("팀 칸과 개선 루프", () => {
  test("혼자 쓰는 레포는 팀 칸을 보지 않고, 여럿이 쓰면 선택 칸으로 남긴다", async () => {
    const solo = await results("team-solo", { "CLAUDE.md": "# 레포\n", ".claude/settings.json": JSON.stringify({ permissions: { deny: ["Read(./.env*)"] } }) });
    expect(["team-plugin", "ops-record", "perm-shared", "team-owner"].map((id) => solo[id].result)).toEqual(["해당없음", "해당없음", "해당없음", "해당없음"]);
    const root = makeRepo("team-many", { "CLAUDE.md": "# 레포\n" });
    addRemote(root);
    commitAs(root, "other");
    const many = (await run(root, makeConfig("team-many-config"))).facts.results;
    expect([many["team-plugin"].result, many["ops-record"].result]).toEqual(["없음", "없음"]);
  });

  test("빈 설정 파일({})은 하네스로 세지 않는다", async () => {
    const empty = await results("team-empty-settings", { ".claude/settings.json": "{}\n", "src/a.ts": "" });
    expect([empty["team-commit"].result, empty["loop-fresh"].result]).toEqual(["없음", "해당없음"]);
    expect((await results("team-claude-empty-settings", { "CLAUDE.md": "# 레포\n", ".claude/settings.json": "{}\n" }))["team-commit"].result).toBe("일부");
  });

  test("지침을 지운 커밋은 「손봤다」로 세지 않는다", async () => {
    const root = makeRepo("fresh-removed", { "CLAUDE.md": "# 레포\n", "src/a.ts": "" });
    gitIn(root, "rm", "-q", "CLAUDE.md");
    gitIn(root, "commit", "-q", "--no-verify", "-m", "remove");
    expect((await run(root, makeConfig("fresh-removed-config"))).facts.results["loop-fresh"].result).toBe("해당없음");
    expect((await results("fresh-kept", { "CLAUDE.md": "# 레포\n" }))["loop-fresh"].result).toBe("있음");
  });
});

describe("구조 문서의 경로", () => {
  test("앱 폴더 기준으로 줄여 쓴 경로는 있는 파일로 보고, 웹 주소는 빼고, 정말 없는 경로만 의심한다", async () => {
    const repo = makeRepo("map", {
      "apps/api/src/main.ts": "",
      "apps/api/migrations/0001.sql": "",
      "docs/architecture.md": "apps/api: `src/main.ts`, `migrations/`, `src/gone.ts`\n개발 모드에서만 `/_partners` 콘솔, `/orders/:id` 화면\n",
    });
    const { facts } = await run(repo, makeConfig("map-config"));
    expect(facts.results["a-map-stale"]).toMatchObject({ result: "의심", evidence: ["docs/architecture.md: `src/gone.ts` 없음"] });
  });
});

describe("점검하지 않을 경로", () => {
  test(".harness-check-ignore에 적은 폴더는 세지 않고, 점검 담당에게도 건너뛰라고 넘긴다", async () => {
    const files = { "src/main.ts": "", "tools/grader/coverage/out.json": "{}" };
    const plain = await run(makeRepo("ignore-off", files), makeConfig("ignore-off-config"));
    expect(plain.facts.results["a-generated-committed"].result).toBe("걸림");
    const ignored = await run(makeRepo("ignore-on", { ...files, ".harness-check-ignore": "# 강의 도구\ntools/grader/\n" }), makeConfig("ignore-on-config"));
    expect(ignored.facts.results["a-generated-committed"].result).toBe("깨끗");
    expect(Object.values(ignored.briefs)[0].skip).toEqual(expect.arrayContaining(["tools/grader/", ".harness-check-ignore"]));
  });
});

describe("지난 결과와 비교", () => {
  test("설정 폴더가 다른 지난 결과와는 비교하지 않는다", () => {
    const parent = path.join(temp, "history");
    const write = (name, configDir) => {
      fs.mkdirSync(path.join(parent, name), { recursive: true });
      fs.writeFileSync(path.join(parent, name, "facts.json"), JSON.stringify({ configDir }));
      fs.writeFileSync(path.join(parent, name, "merged.json"), JSON.stringify({ results: {} }));
    };
    write("20261115-100000", "~/.claude-workshop");
    write("20261115-110000", "~/.claude");
    const out = path.join(parent, "20261115-120000");
    expect(findPrevious(out, "~/.claude-workshop")?.name).toBe("20261115-100000");
    expect(findPrevious(out, "~/.other")).toBeNull();
  });
});

describe("보고서 합치기", () => {
  const checklist = loadChecklist();
  const facts = {
    results: Object.fromEntries(checklist.items.map((i) => [i.id, { result: i.kind === "안티" ? "깨끗" : "있음", evidence: [], note: "", by: "스캔" }])),
    waiting: { g1: ["flow-spec", "a-stop-loop"] },
  };
  facts.results["a-stop-loop"] = { result: "의심", evidence: [], note: "", by: "스캔" };
  facts.results["team-owner"] = { result: "없음", evidence: [], note: "", by: "스캔" };
  // 선택 칸은 비어 있어도 먼저 고칠 곳으로 고르지 않는다.
  facts.results["perm-sandbox"] = { result: "없음", evidence: [], note: "", by: "스캔" };

  test("맡긴 항목의 허용된 값만 받는다", () => {
    const { merged, problems } = merge(checklist, facts, {
      g1: { results: [
        { id: "a-stop-loop", result: "걸림", evidence: ["a:1"], note: "탈출 조건 없음" },
        { id: "flow-spec", result: "좋음" },
        { id: "a-bypass", result: "걸림" },
      ] },
    });
    expect(merged["a-stop-loop"].result).toBe("걸림");
    expect(merged["flow-spec"].result).toBe("있음");
    expect(merged["a-bypass"].result).toBe("깨끗");
    expect(problems).toHaveLength(2);
  });

  test("한 줄 진단은 강의 집의 층 이름으로 가장 찬 층과 가장 빈 층을 짚는다", () => {
    const all = Object.fromEntries(checklist.items.map((i) => [i.id, { result: i.kind === "안티" ? "깨끗" : "있음" }]));
    expect(diagnose(checklist, all).headline).toBe("네 층 모두 잘 갖춰져 있어요.");
    const thirdEmpty = Object.fromEntries(checklist.items.map((i) => [i.id, { result: i.kind === "안티" ? "깨끗" : i.floor === 3 ? "없음" : "있음" }]));
    expect(diagnose(checklist, thirdEmpty).headline).toBe("1층 에이전트와 하네스는 잘 갖춰져 있어요. 3층 멀티에이전트와 루프를 채울 차례예요.");
    const firstEmpty = Object.fromEntries(checklist.items.map((i) => [i.id, { result: i.kind === "안티" ? "깨끗" : i.floor === 1 ? "없음" : "있음" }]));
    expect(diagnose(checklist, firstEmpty).headline).toBe("1층 에이전트와 하네스가 아직 비어 있어요. 층은 아래부터 쌓으니 여기부터 채워 보세요.");
  });

  test("먼저 고칠 곳은 손볼 곳, 그다음 아래층 빈 곳이다", () => {
    const empty = Object.fromEntries(checklist.items.map((i) => [i.id, { result: i.kind === "안티" ? "깨끗" : "있음" }]));
    empty["long-goal"] = { result: "없음" };
    empty["guide-root"] = { result: "일부" };
    // 불편이 3층(오래 맡기기) 쪽이어도 1층 빈 곳이 먼저다.
    expect(pickTop(checklist, empty, "계속 지켜봐야 한다").map((i) => i.id)).toEqual(["guide-root", "long-goal"]);
  });

  test("먼저 고칠 곳은 잘못 쓴 곳이 빈 곳보다 앞이다", () => {
    const { merged } = merge(checklist, facts, { g1: { results: [{ id: "a-stop-loop", result: "걸림" }] } });
    expect(pickTop(checklist, merged).map((i) => i.id)).toEqual(["a-stop-loop", "team-owner"]);
  });
});
