// Skill · 서브에이전트 · MCP 읽기 테스트.
// 고정 자료(tools/observer/fixtures/subagent-session)는 Claude Code 2.1.346으로 실제 실행한 세션에서 경로·개인 정보를 걷어낸 것이다.
// 실습 1-5처럼 reconcile-payments Skill이 payment-matcher 담당을 띄우고, 담당이 MCP 도구 둘(grabmarket-db · grabmarket-partners)을 부른다.
// 질문 1 「2026-11-13 결제 맞춰 줘」는 Claude가 Skill 도구로, 질문 2 「/reconcile-payments 2026-11-12」는 사람이 슬래시 명령으로 Skill을 불렀다.
// 담당의 기대값은 같은 실행에서 Claude Code가 Agent 결과(toolUseResult)에 적은 값(toolsUsed, 마지막 요청 usage)이다.
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SessionStore } from "./store.ts";

const FIXTURE = path.join(import.meta.dirname, "..", "fixtures", "subagent-session");
const SESSION = "a31206c1-0ae9-40aa-a322-9db877445b31";

function storeAt(projectDir: string): SessionStore {
  return new SessionStore({ configDir: projectDir, projectDir, instructionsDir: path.join(projectDir, "no-instructions") }, projectDir);
}

describe("Skill · 서브에이전트 · MCP", () => {
  const temps: string[] = [];
  afterEach(() => {
    for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it("Skill 이름, 담당 이름, 담당 안에서 부른 MCP 도구와 토큰을 Agent 호출에 붙인다", () => {
    const store = storeAt(FIXTURE);
    store.refresh();
    const detail = store.detail(SESSION);
    expect(detail?.unreadable).toEqual([]);
    const tools = detail?.requests.flatMap((request) => request.tools) ?? [];
    expect(tools.map((tool) => [tool.name, tool.target, tool.summary])).toEqual([
      ["Skill", "reconcile-payments", "2026-11-13"],
      ["Agent", "payment-matcher", "2026-11-13 결제 대조"],
      ["Agent", "payment-matcher", "2026-11-12 결제 대조"],
    ]);

    const runs = tools.flatMap((tool) => (tool.subagent === null ? [] : [tool.subagent]));
    expect(runs.map((run) => [run.agentId, run.agentType])).toEqual([
      ["acef964d775792ea1", "payment-matcher"],
      ["a7c8864e18294f4e8", "payment-matcher"],
    ]);
    // MCP 도구는 서버가 정한 입력 이름(date)을 그대로 보인다.
    expect(runs.map((run) => run.requests.flatMap((request) => request.tools).at(-1)?.summary)).toEqual(["date: 2026-11-13", "date: 2026-11-12"]);
    for (const run of runs) {
      expect(run.unreadable).toEqual([]);
      expect(run.requests.flatMap((request) => request.tools.map((tool) => [tool.name, tool.status]))).toEqual([
        ["mcp__grabmarket-db__query", "done"],
        ["mcp__grabmarket-partners__list_transactions", "done"],
      ]);
    }
    // Claude Code가 담당 결과에 적은 마지막 요청 usage(input · cache_creation · cache_read · output).
    expect(runs.map((run) => run.requests.at(-1)?.tokens)).toEqual([
      { input: 2, cacheWrite: 1001, cacheRead: 2070, output: 968 },
      { input: 2, cacheWrite: 826, cacheRead: 2070, output: 900 },
    ]);
  });

  it("사람이 슬래시 명령으로 부른 Skill은 그 질문의 요청에 이름을 남기고, 질문에는 인자까지 보인다", () => {
    const store = storeAt(FIXTURE);
    store.refresh();
    const requests = store.detail(SESSION)?.requests ?? [];
    expect(requests.filter((request) => request.prompt !== null).map((request) => [request.prompt, request.skill])).toEqual([
      ["2026-11-13 결제 맞춰 줘", null],
      ["/reconcile-payments 2026-11-12", "reconcile-payments"],
    ]);
  });

  it("담당이 일한 시간은 담당 기록으로 잰다: 백그라운드 담당은 Agent 호출이 1.6초에 끝나도 2분 6초를 보인다", () => {
    // P3 시범(2026-12-14)의 백그라운드 inquiry-reader 실행 시각. Agent 호출 11:08:54.517 → 「띄웠다」 답 11:08:56.108,
    // 담당 기록 첫 줄 11:08:56.106 → 마지막 줄 11:11:02.223(보고서의 실제 소요 2분 6초).
    const dir = mkdtempSync(path.join(os.tmpdir(), "observer-background-"));
    temps.push(dir);
    const id = "s-background";
    const usage = { input_tokens: 3, cache_creation_input_tokens: 10, cache_read_input_tokens: 100, output_tokens: 20 };
    const line = (record: object): string => JSON.stringify({ sessionId: id, ...record });
    writeFileSync(
      path.join(dir, `${id}.jsonl`),
      [
        line({ type: "assistant", timestamp: "2026-12-14T11:08:54.517Z", message: { id: "msg_main", model: "claude-sonnet-5-5", usage, content: [{ type: "tool_use", id: "toolu_bg", name: "Agent", input: { subagent_type: "inquiry-reader", description: "열린 문의 정리", run_in_background: true } }] } }),
        line({ type: "user", timestamp: "2026-12-14T11:08:56.108Z", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_bg", content: "Async agent launched successfully." }] } }),
        "",
      ].join("\n"),
    );
    const agentDir = path.join(dir, id, "subagents");
    mkdirSync(agentDir, { recursive: true });
    writeFileSync(path.join(agentDir, "agent-abg.meta.json"), JSON.stringify({ agentType: "inquiry-reader", toolUseId: "toolu_bg", requestShape: "background", finished: true }));
    writeFileSync(
      path.join(agentDir, "agent-abg.jsonl"),
      [
        line({ type: "user", isSidechain: true, timestamp: "2026-12-14T11:08:56.106Z", message: { role: "user", content: "열린 문의를 정리해 주세요" } }),
        line({ type: "assistant", isSidechain: true, timestamp: "2026-12-14T11:08:58.000Z", message: { id: "msg_sub", model: "claude-haiku-5-5", usage, content: [{ type: "text", text: "정리했습니다" }] } }),
        line({ type: "user", isSidechain: true, timestamp: "2026-12-14T11:11:02.223Z", message: { role: "user", content: "끝" } }),
        "",
      ].join("\n"),
    );

    const store = storeAt(dir);
    store.refresh();
    const tool = store.detail(id)?.requests[0]?.tools[0];
    expect(tool?.durationMs).toBe(1591);
    expect(tool?.subagent?.durationMs).toBe(126_117);
  });

  it("포그라운드 담당도 같은 기준으로 재고, Agent 호출 시간과 거의 같다", () => {
    const store = storeAt(FIXTURE);
    store.refresh();
    const agents = store.detail(SESSION)?.requests.flatMap((request) => request.tools).filter((tool) => tool.subagent !== null) ?? [];
    expect(agents).toHaveLength(2);
    for (const tool of agents) expect(Math.abs((tool.subagent?.durationMs ?? 0) - (tool.durationMs ?? 0))).toBeLessThan(100);
  });

  it("담당이 일하는 동안 본 대화 파일이 그대로여도, 담당 기록이 늘면 그 세션이 바뀐 것으로 알린다", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "observer-subagents-"));
    temps.push(dir);
    // filter를 빼면 Windows의 Node 22가 한글 경로에서 프로세스째 죽는다.
    cpSync(FIXTURE, dir, { recursive: true, filter: () => true });
    const agentFile = path.join(dir, SESSION, "subagents", "agent-acef964d775792ea1.jsonl");
    const lines = readFileSync(agentFile, "utf8").split("\n").filter((line) => line !== "");
    const firstTool = lines.findIndex((line) => line.includes("mcp__grabmarket-db__query"));
    writeFileSync(agentFile, `${lines.slice(0, firstTool + 1).join("\n")}\n`);

    const store = storeAt(dir);
    store.refresh();
    const innerTools = (): string[] =>
      store.detail(SESSION)?.requests.flatMap((request) => request.tools.flatMap((tool) => tool.subagent?.requests.flatMap((inner) => inner.tools.map((t) => `${t.name}:${t.status}`)) ?? [])) ?? [];
    expect(innerTools().slice(0, 1)).toEqual(["mcp__grabmarket-db__query:running"]);

    appendFileSync(agentFile, `${lines.slice(firstTool + 1).join("\n")}\n`);
    expect(store.refresh()).toEqual([SESSION]);
    expect(innerTools().slice(0, 2)).toEqual(["mcp__grabmarket-db__query:done", "mcp__grabmarket-partners__list_transactions:done"]);
  });
});
