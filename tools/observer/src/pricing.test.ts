// 요청별 비용 추정: 가격표의 값으로 토큰 종류마다 따로 곱한다.
import { describe, expect, it } from "vitest";
import { requestCostUSD } from "./pricing.ts";
import type { Request } from "./transcript.ts";

function request(model: string | null, tokens: Request["tokens"], cacheWrite1h: number | null = null): Request {
  return { index: 1, messageId: "m", at: "2026-12-13T00:00:00.000Z", prompt: null, skill: null, reply: null, hooks: [], tokens, total: 0, tools: [], model, effort: null, thinkingTokens: null, thinkingMs: null, cacheWrite1h };
}

describe("요청별 비용 추정", () => {
  it("입력 · 5분 쓰기 · 1시간 쓰기 · 캐시 읽기 · 출력을 각자 값으로 곱한다 (Sonnet 5.5: 2 · 2.5 · 4 · 0.1 · 10 달러/100만)", () => {
    const cost = requestCostUSD(request("claude-sonnet-5-5", { input: 1_000_000, cacheWrite: 3_000_000, cacheRead: 10_000_000, output: 100_000 }, 1_000_000));
    // 2 + 2×2.5 + 1×4 + 10×0.1 + 0.1×10 = 13
    expect(cost).toBeCloseTo(13, 6);
  });

  it("날짜가 붙은 모델 ID도 앞부분으로 찾고, 더 긴 이름을 먼저 맞춘다", () => {
    expect(requestCostUSD(request("claude-opus-4-1-20250805", { input: 1_000_000, cacheWrite: 0, cacheRead: 0, output: 0 }))).toBeCloseTo(15, 6);
    expect(requestCostUSD(request("claude-opus-4-20250514", { input: 1_000_000, cacheWrite: 0, cacheRead: 0, output: 0 }))).toBeCloseTo(15, 6);
    expect(requestCostUSD(request("claude-opus-5-5", { input: 1_000_000, cacheWrite: 0, cacheRead: 0, output: 0 }))).toBeCloseTo(4, 6);
  });

  it("Haiku 5.5는 실린 토큰이 10만을 넘으면 높은 값을 쓴다", () => {
    expect(requestCostUSD(request("claude-haiku-5-5", { input: 100_000, cacheWrite: 0, cacheRead: 0, output: 0 }))).toBeCloseTo(0.01, 6);
    expect(requestCostUSD(request("claude-haiku-5-5", { input: 100_001, cacheWrite: 0, cacheRead: 0, output: 0 }))).toBeCloseTo(0.0500005, 6);
  });

  it("모델을 모르거나 가격표에 없으면 추정하지 않는다", () => {
    expect(requestCostUSD(request(null, { input: 1, cacheWrite: 0, cacheRead: 0, output: 0 }))).toBeNull();
    expect(requestCostUSD(request("some-other-model", { input: 1, cacheWrite: 0, cacheRead: 0, output: 0 }))).toBeNull();
  });
});
