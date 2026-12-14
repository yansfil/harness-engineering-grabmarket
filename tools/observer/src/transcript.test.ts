// 세션 기록 읽기 테스트. 고정 자료(tools/observer/fixtures)는 Claude Code 2.1.323으로 실제 실행한 세션에서
// 경로·개인 정보를 걷어낸 것이다. 기대값은 같은 실행의 `claude -p --output-format json` 결과(요청 수·토큰 합계)와 맞췄다.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findBranches } from "./branches.ts";
import { buildInstructionMap } from "./instructions.ts";
import { MESSAGE_MAX, parseTranscript, TEXT_MAX, TranscriptBuilder } from "./transcript.ts";

const fixture = (name: string): string => readFileSync(path.join(import.meta.dirname, "..", "fixtures", name), "utf8");

function assistantLine(messageId: string, block: unknown, usage = { input_tokens: 3, cache_creation_input_tokens: 100, cache_read_input_tokens: 2000, output_tokens: 40 }): string {
  return JSON.stringify({
    type: "assistant",
    uuid: `u-${messageId}-${JSON.stringify(block).length}`,
    timestamp: "2026-11-16T01:00:00.000Z",
    message: { id: messageId, model: "claude-haiku-5-5", content: [block], usage },
  });
}

describe("요청별 토큰", () => {
  it("같은 message.id로 나뉜 줄(thinking·text·tool_use)은 요청 하나로 한 번만 센다", () => {
    const text = [
      assistantLine("msg_A", { type: "thinking", thinking: "" }),
      assistantLine("msg_A", { type: "text", text: "읽어 볼게요" }),
      assistantLine("msg_A", { type: "tool_use", id: "toolu_1", name: "Read", input: { file_path: "a.ts" } }),
      "",
    ].join("\n");
    const { requests } = parseTranscript(text);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.tokens).toEqual({ input: 3, cacheWrite: 100, cacheRead: 2000, output: 40 });
    expect(requests[0]?.total).toBe(2143);
    expect(requests[0]?.tools.map((tool) => tool.name)).toEqual(["Read"]);
  });

  it("실제 세션: 요청 5개, 토큰 4종 합계가 Claude Code가 보고한 사용량과 같다", () => {
    const { requests } = parseTranscript(fixture("session-original.jsonl"));
    // claude -p 결과의 usage: input 10, cache_creation 49981, cache_read 196317, output 1159
    const sum = (key: "input" | "cacheWrite" | "cacheRead" | "output"): number => requests.reduce((total, request) => total + request.tokens[key], 0);
    expect(requests).toHaveLength(5);
    expect([sum("input"), sum("cacheWrite"), sum("cacheRead"), sum("output")]).toEqual([10, 49981, 196317, 1159]);
    expect(requests.map((request) => request.tools.map((tool) => tool.name).join(","))).toEqual(["Read", "Read", "Bash", "Bash", ""]);
  });

  it("도구 결과가 오면 걸린 시간과 끝남을, 아직 안 왔으면 진행 중을 보인다", () => {
    const builder = new TranscriptBuilder();
    builder.addLine(assistantLine("msg_A", { type: "tool_use", id: "toolu_1", name: "Bash", input: { command: "npm run verify" } }));
    expect(builder.build().requests[0]?.tools[0]).toMatchObject({ status: "running", durationMs: null, summary: "npm run verify" });
    builder.addLine(
      JSON.stringify({ type: "user", timestamp: "2026-11-16T01:00:14.200Z", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_1", content: "ok" }] } }),
    );
    expect(builder.build().requests[0]?.tools[0]).toMatchObject({ status: "done", durationMs: 14200 });
  });
});

describe("도구 호출 요약", () => {
  it("Bash 명령은 레포로 옮겨 가는 cd 앞머리를 떼고, Claude가 붙인 설명을 따로 둔다", () => {
    const line = JSON.stringify({
      type: "assistant",
      timestamp: "2026-11-16T01:00:00.000Z",
      cwd: "/Users/student/grabmarket",
      message: { id: "msg_A", model: "claude-haiku-5-5", content: [{ type: "tool_use", id: "toolu_1", name: "Bash", input: { command: 'cd "/Users/student/grabmarket" && npm test -- orders', description: "주문 테스트 돌리기" } }], usage: { input_tokens: 1, output_tokens: 1 } },
    });
    expect(parseTranscript(`${line}\n`).requests[0]?.tools[0]).toMatchObject({ summary: "npm test -- orders", description: "주문 테스트 돌리기" });
  });
});

describe("권한에 막힌 호출", () => {
  it("권한 규칙(deny)에 막힌 호출과 사람이 거절한 호출을 나눠 알아보고, Claude가 받은 말을 남긴다", () => {
    const builder = new TranscriptBuilder();
    builder.addLine(assistantLine("msg_A", { type: "tool_use", id: "toolu_1", name: "Read", input: { file_path: ".env" } }));
    builder.addLine(assistantLine("msg_A", { type: "tool_use", id: "toolu_2", name: "Bash", input: { command: "cat .env" } }));
    builder.addLine(assistantLine("msg_A", { type: "tool_use", id: "toolu_3", name: "Edit", input: { file_path: "a.ts" } }));
    const result = (id: string, content: string): string =>
      JSON.stringify({ type: "user", timestamp: "2026-11-16T01:00:01.000Z", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, is_error: true, content }] } });
    builder.addLine(result("toolu_1", "<tool_use_error>File is in a directory that is denied by your permission settings.</tool_use_error>"));
    builder.addLine(result("toolu_2", "Permission to use Bash with command cat .env has been denied."));
    builder.addLine(result("toolu_3", "The user doesn't want to proceed with this tool use. The tool use was rejected."));
    const tools = builder.build().requests[0]?.tools ?? [];
    expect(tools.map((tool) => [tool.name, tool.deniedBy, tool.blockedBy])).toEqual([
      ["Read", "rule", null],
      ["Bash", "rule", null],
      ["Edit", "person", null],
    ]);
    expect(tools[0]?.deniedMessage).toBe("File is in a directory that is denied by your permission settings.");
  });
});

describe("질문·응답·Hook", () => {
  it("사람 메시지와 세션 시작 Hook은 다음 요청에, 도구를 막은 Hook은 그 도구를 부른 요청에 붙는다", () => {
    const builder = new TranscriptBuilder();
    const at = "2026-11-16T01:00:00.000Z";
    builder.addLine(JSON.stringify({ type: "attachment", timestamp: at, attachment: { type: "hook_success", hookName: "SessionStart:startup", hookEvent: "SessionStart", stdout: "지금 상태", exitCode: 0, command: "node a.mjs", durationMs: 120 } }));
    builder.addLine(JSON.stringify({ type: "user", timestamp: at, message: { role: "user", content: '<pasted_content id="x">마이그레이션 고쳐 줘</pasted_content id="x">' } }));
    builder.addLine(assistantLine("msg_A", { type: "tool_use", id: "toolu_1", name: "Edit", input: { file_path: "m.sql" } }));
    builder.addLine(
      JSON.stringify({
        type: "user",
        timestamp: "2026-11-16T01:00:01.000Z",
        message: { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_1", is_error: true, content: "PreToolUse:Edit hook error: [node guard.mjs]: 이미 적용된 마이그레이션입니다." }] },
      }),
    );
    builder.addLine(assistantLine("msg_B", { type: "text", text: "막혔습니다." }));

    const [first, second] = builder.build().requests;
    expect(first?.prompt).toBe("마이그레이션 고쳐 줘");
    expect(first?.hooks.map((hook) => [hook.name, hook.outcome, hook.output])).toEqual([
      ["SessionStart:startup", "ok", "지금 상태"],
      ["PreToolUse:Edit", "blocked", "이미 적용된 마이그레이션입니다."],
    ]);
    expect(first?.tools[0]?.blockedBy).toBe("PreToolUse:Edit");
    expect(second).toMatchObject({ prompt: null, reply: "막혔습니다.", hooks: [] });
  });
  it("Hook 글은 JSON이면 넘긴 말만 꺼내고, 같은 글을 다시 담은 첨부는 실행으로 세지 않고, 막지 않은 오류는 오류로 둔다", () => {
    const builder = new TranscriptBuilder();
    const at = "2026-11-16T01:00:00.000Z";
    const hook = (attachment: object): string => JSON.stringify({ type: "attachment", timestamp: at, attachment });
    builder.addLine(hook({ type: "hook_success", hookName: "SessionStart:startup", hookEvent: "SessionStart", stdout: JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: "열린 이슈 3개" } }), exitCode: 0 }));
    builder.addLine(hook({ type: "hook_additional_context", content: ["열린 이슈 3개"] }));
    builder.addLine(hook({ type: "hook_success", hookName: "SessionStart:startup", hookEvent: "SessionStart", stdout: "{}\n", exitCode: 0 }));
    builder.addLine(hook({ type: "hook_non_blocking_error", hookName: "SessionStart:startup", hookEvent: "SessionStart", stderr: "EAGAIN", stdout: "", exitCode: 1 }));
    builder.addLine(assistantLine("msg_A", { type: "text", text: "안녕하세요" }));

    expect(builder.build().requests[0]?.hooks.map((run) => [run.outcome, run.output])).toEqual([
      ["ok", "열린 이슈 3개"],
      ["ok", null],
      ["error", "EAGAIN"],
    ]);
  });
});

describe("읽지 못한 줄", () => {
  it("건너뛰지 않고 줄 번호·몇 번째 요청 뒤인지·이유를 남긴다", () => {
    const lines = fixture("session-original.jsonl").split("\n");
    lines.pop();
    const firstAssistant = lines.findIndex((line) => line.includes('"type": "assistant"'));
    lines.splice(firstAssistant + 2, 0, '{"type": "assistant", "message": {"id": "msg_x", "con');
    lines.push('{"hello": "world"}');
    const { unreadable, requests, lineCount } = parseTranscript(`${lines.join("\n")}\n`);
    expect(lineCount).toBe(lines.length);
    expect(unreadable).toEqual([
      { line: firstAssistant + 3, afterRequest: 1, reason: "JSON으로 읽을 수 없어요" },
      { line: lines.length, afterRequest: 5, reason: "알 수 없는 줄 형식이에요" },
    ]);
    expect(requests).toHaveLength(5);
  });

  it("Claude Code가 쓰지 않는 줄 종류와 모양이 다른 user 줄은 읽지 못한 줄로 센다", () => {
    const lines = [
      assistantLine("msg_A", { type: "text", text: "a" }),
      JSON.stringify({ type: "future-assistant-v2", timestamp: "2026-11-16T00:00:00Z", message: { id: "new-format" } }),
      JSON.stringify({ type: "user", timestamp: "2026-11-16T00:00:00Z", message: 42 }),
      JSON.stringify({ type: "file-history-snapshot", messageId: "m", snapshot: {} }),
    ];
    expect(parseTranscript(`${lines.join("\n")}\n`).unreadable).toEqual([
      { line: 2, afterRequest: 1, reason: "알 수 없는 줄 종류예요(future-assistant-v2)" },
      { line: 3, afterRequest: 1, reason: "알 수 없는 줄 형식이에요" },
    ]);
  });

  it("실제 세션 기록의 줄은 모두 읽는다", () => {
    for (const name of ["session-original.jsonl", "session-fork.jsonl", "session-branch.jsonl"]) {
      expect(parseTranscript(fixture(name)).unreadable).toEqual([]);
    }
  });

  it("Claude Code 2.1.346이 더한 접속 경로 줄(api-request-route)은 읽고 넘긴다", () => {
    const line = JSON.stringify({ type: "api-request-route", provider: "anthropic", credential: "login", sessionId: "s" });
    expect(parseTranscript(`${line}\n`).unreadable).toEqual([]);
  });

  it("토큰 정보가 없는 응답 줄도 읽지 못한 줄로 센다", () => {
    const line = JSON.stringify({ type: "assistant", timestamp: "2026-11-16T01:00:00.000Z", message: { id: "msg_A", model: "claude-haiku-5-5", content: [] } });
    expect(parseTranscript(`${line}\n`).unreadable).toEqual([{ line: 1, afterRequest: 0, reason: "토큰 정보가 없는 응답 줄이에요" }]);
  });

  it("줄바꿈으로 닫히지 않은 마지막 조각은 아직 쓰는 중이라 읽지 못한 줄로 세지 않는다", () => {
    const whole = `${assistantLine("msg_A", { type: "text", text: "a" })}\n`;
    const result = parseTranscript(`${whole}{"type": "assist`);
    expect(result.unreadable).toEqual([]);
    expect(result.lineCount).toBe(1);
  });
});

describe("모델 · effort · 생각", () => {
  it("요청마다 모델, effort, 생각 토큰과 생각 시간을 읽는다", () => {
    const usage = { input_tokens: 2, cache_creation_input_tokens: 10, cache_read_input_tokens: 100, output_tokens: 300, output_tokens_details: { thinking_tokens: 120 } };
    const thinking = JSON.stringify({ type: "assistant", timestamp: "2026-11-16T01:00:00.000Z", effort: "high", thinkingDurationMs: 900, message: { id: "msg_A", model: "claude-sonnet-5-5", content: [{ type: "thinking", thinking: "" }], usage } });
    const text = JSON.stringify({ type: "assistant", timestamp: "2026-11-16T01:00:01.000Z", effort: "high", message: { id: "msg_A", model: "claude-sonnet-5-5", content: [{ type: "text", text: "답" }], usage } });
    const [request] = parseTranscript(`${thinking}\n${text}\n${assistantLine("msg_B", { type: "text", text: "다음" })}\n`).requests;
    expect(request).toMatchObject({ model: "claude-sonnet-5-5", effort: "high", thinkingTokens: 120, thinkingMs: 900 });
    const second = parseTranscript(`${assistantLine("msg_B", { type: "text", text: "다음" })}\n`).requests[0];
    expect(second).toMatchObject({ model: "claude-haiku-5-5", effort: null, thinkingTokens: null, thinkingMs: null });
  });
});

describe("응답 전문", () => {
  it("Claude의 응답은 Hook 글보다 길게(MESSAGE_MAX자까지) 남긴다", () => {
    const long = "가".repeat(TEXT_MAX * 3);
    const reply = parseTranscript(`${assistantLine("msg_A", { type: "text", text: long })}\n`).requests[0]?.reply;
    expect(reply).toBe(long);
    const huge = parseTranscript(`${assistantLine("msg_B", { type: "text", text: "나".repeat(MESSAGE_MAX + 10) })}\n`).requests[0]?.reply;
    expect(huge?.length).toBe(MESSAGE_MAX);
    expect(huge?.endsWith("…")).toBe(true);
  });
});

describe("세션 비용", () => {
  it("Claude Code가 남긴 마지막 cost-state 줄의 합계와 모델별 비용을 읽고, 없으면 null이다", () => {
    const cost = (total: number): string => JSON.stringify({ type: "cost-state", sessionId: "s", totalCostUSD: total, modelUsage: { "claude-sonnet-5-5": { inputTokens: 1, costUSD: total } } });
    expect(parseTranscript(`${cost(0.5)}\n${cost(1.25)}\n`).cost).toEqual({ totalUSD: 1.25, byModel: { "claude-sonnet-5-5": 1.25 } });
    expect(parseTranscript(`${assistantLine("msg_A", { type: "text", text: "답" })}\n`).cost).toBeNull();
  });
});

describe("세션 이름", () => {
  it("/rename으로 붙인 이름이 Claude Code가 지은 이름보다 앞서고, 마지막 이름을 쓴다", () => {
    const line = (record: object): string => JSON.stringify({ sessionId: "s", ...record });
    const named = (lines: string[]): string | null => parseTranscript(`${lines.join("\n")}\n`).name;
    expect(named([line({ type: "ai-title", aiTitle: "주문 필터" })])).toBe("주문 필터");
    expect(named([line({ type: "ai-title", aiTitle: "주문 필터" }), line({ type: "custom-title", customTitle: "GM-001" }), line({ type: "ai-title", aiTitle: "다른 이름" })])).toBe("GM-001");
    expect(named([line({ type: "custom-title", customTitle: "하나" }), line({ type: "custom-title", customTitle: "둘" })])).toBe("둘");
    expect(named([])).toBeNull();
  });
});

describe("갈라진 세션", () => {
  const original = { id: "e5fb3173-7774-44a9-a7f5-7314601088bf", transcript: parseTranscript(fixture("session-original.jsonl")) };
  const fork = { id: "99edf449-773b-4f9f-a13c-5d934557b7e2", transcript: parseTranscript(fixture("session-fork.jsonl")) };
  const branch = { id: "b7a2c4e1-3d5f-4a6b-8c9d-0e1f2a3b4c5d", transcript: parseTranscript(fixture("session-branch.jsonl")) };

  it("--fork-session으로 만든 세션은 원본을 찾고 같은 요청 수를 센다", () => {
    const links = findBranches([fork, original]);
    expect(links.get(fork.id)).toEqual({ parentId: original.id, kind: "fork", sharedRequests: 5 });
    expect(links.has(original.id)).toBe(false);
  });

  it("/branch로 만든 세션은 forkedFrom으로 원본을 찾는다", () => {
    const links = findBranches([original, fork, branch]);
    expect(links.get(branch.id)).toEqual({ parentId: original.id, kind: "branch", sharedRequests: 5 });
    expect(links.get(fork.id)?.parentId).toBe(original.id);
  });

  it("uuid를 나누지 않는 세션끼리는 갈라진 것으로 보지 않는다", () => {
    const other = { id: "other", transcript: parseTranscript(`${assistantLine("msg_Z", { type: "text", text: "z" })}\n`) };
    expect(findBranches([original, other]).size).toBe(0);
  });
});

describe("지침 지도", () => {
  it("Hook 기록으로 읽힌 지침의 이유·계기 파일·몇 번째 요청 뒤인지를, 기록에 없는 레포 지침은 안 읽힘으로 둔다", () => {
    const { requests } = parseTranscript(fixture("session-original.jsonl"));
    const root = "/Users/student/grabmarket";
    const map = buildInstructionMap(fixture("instructions-original.jsonl"), root, ["CLAUDE.md", "apps/api/CLAUDE.md", "apps/web/CLAUDE.md", ".claude/rules/money.md"], requests);
    const byPath = new Map(map.files.map((file) => [file.path, file]));
    expect(byPath.get("CLAUDE.md")?.loads[0]).toMatchObject({ reason: "session_start", afterRequest: 0, trigger: null });
    expect(byPath.get("apps/api/CLAUDE.md")?.loads[0]).toMatchObject({ reason: "nested_traversal", afterRequest: 1, trigger: "apps/api/src/orders/web/order-controller.ts" });
    expect(byPath.get(".claude/rules/layering.md")?.loads[0]).toMatchObject({ reason: "path_glob_match", afterRequest: 2, trigger: "apps/api/src/orders/application/order-service.ts" });
    expect(byPath.get("apps/web/CLAUDE.md")?.loads).toEqual([]);
    expect(byPath.get("/Users/student/.claude/CLAUDE.md")?.insideRepo).toBe(false);
    expect(map.unreadable).toEqual([]);
  });

  it("알아볼 수 없는 기록 줄은 줄 번호와 함께 남긴다", () => {
    const map = buildInstructionMap('{"observed_at":"x"}\nnot json\n', "/repo", [], []);
    expect(map.unreadable.map((problem) => problem.line)).toEqual([1, 2]);
  });
});
