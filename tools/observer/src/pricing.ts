// 요청 하나의 비용 추정. Claude Code는 세션 합계(cost-state)만 기록에 남기므로, 요청별 비용은 공개 가격표로 계산한다.
// 가격(USD, 100만 토큰당)은 https://platform.claude.com/docs/en/about-claude/pricing 에서 옮겼다(2026-12-13 확인).
// 가격이 바뀌면 이 표만 고친다. 표에 없는 모델은 추정하지 않는다(null).
import type { Request } from "./transcript.ts";

interface Price {
  input: number;
  write5m: number;
  write1h: number;
  read: number;
  output: number;
}

const price = (input: number, write5m: number, write1h: number, read: number, output: number): Price => ({ input, write5m, write1h, read, output });

/** 모델 ID 앞부분 → 가격. 날짜가 붙은 ID(예: claude-sonnet-4-5-20250929)도 앞부분으로 찾는다. 긴 것부터 맞춘다. */
const PRICES: [prefix: string, price: Price][] = [
  ["claude-fable-5-2", price(8, 10, 16, 0.2, 40)],
  ["claude-mythos-5-2", price(8, 10, 16, 0.2, 40)],
  ["claude-fable-5-1", price(10, 12.5, 20, 0.25, 50)],
  ["claude-mythos-5-1", price(10, 12.5, 20, 0.25, 50)],
  ["claude-fable-5", price(10, 12.5, 20, 1, 50)],
  ["claude-mythos-5", price(10, 12.5, 20, 1, 50)],
  ["claude-opus-5-5", price(4, 5, 8, 0.2, 20)],
  ["claude-opus-5", price(5, 6.25, 10, 0.5, 25)],
  ["claude-opus-4-8", price(5, 6.25, 10, 0.5, 25)],
  ["claude-opus-4-7", price(5, 6.25, 10, 0.5, 25)],
  ["claude-opus-4-6", price(5, 6.25, 10, 0.5, 25)],
  ["claude-opus-4-5", price(5, 6.25, 10, 0.5, 25)],
  ["claude-opus-4-1", price(15, 18.75, 30, 1.5, 75)],
  ["claude-opus-4", price(15, 18.75, 30, 1.5, 75)],
  ["claude-sonnet-5-5", price(2, 2.5, 4, 0.1, 10)],
  ["claude-sonnet-5", price(2, 2.5, 4, 0.2, 10)],
  ["claude-sonnet-4-6", price(3, 3.75, 6, 0.3, 15)],
  ["claude-sonnet-4-5", price(3, 3.75, 6, 0.3, 15)],
  ["claude-sonnet-4", price(3, 3.75, 6, 0.3, 15)],
  ["claude-haiku-4-5", price(1, 1.25, 2, 0.1, 5)],
];

/** Haiku 5.5는 요청에 실린 토큰이 100,000을 넘으면 값이 오른다. */
const HAIKU_5_5 = { small: price(0.1, 0.125, 0.2, 0.01, 0.5), large: price(0.5, 0.625, 1, 0.05, 2.5), limit: 100_000 };

function priceOf(model: string, contextTokens: number): Price | null {
  if (model.startsWith("claude-haiku-5-5")) return contextTokens > HAIKU_5_5.limit ? HAIKU_5_5.large : HAIKU_5_5.small;
  let best: [string, Price] | null = null;
  for (const entry of PRICES) if (model.startsWith(entry[0]) && (best === null || entry[0].length > best[0].length)) best = entry;
  return best?.[1] ?? null;
}

/** 요청 하나의 추정 비용(USD). 모델을 모르거나 가격표에 없으면 null. 캐시 쓰기를 5분 · 1시간으로 나눈 기록이 없으면 5분으로 본다. */
export function requestCostUSD(request: Request): number | null {
  if (request.model === null) return null;
  const t = request.tokens;
  const p = priceOf(request.model, t.input + t.cacheWrite + t.cacheRead);
  if (p === null) return null;
  const write1h = Math.min(request.cacheWrite1h ?? 0, t.cacheWrite);
  const write5m = t.cacheWrite - write1h;
  return (t.input * p.input + write5m * p.write5m + write1h * p.write1h + t.cacheRead * p.read + t.output * p.output) / 1_000_000;
}
