import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { z } from "zod";
import type { ApiEndpoints } from "../generated/api-types.ts";
import type { ENDPOINTS } from "./endpoints.ts";
import { GENERATED_MARKER, renderGenerated } from "./generate.ts";

const root = path.resolve(import.meta.dirname, "../../..");

describe("npm run gen 생성물", () => {
  const rendered = Object.entries(renderGenerated());

  it.each(rendered)("%s가 커밋된 파일과 같다(다르면 npm run gen을 돌려 커밋한다)", (relative, content) => {
    expect(readFileSync(path.join(root, relative), "utf8")).toBe(content);
  });

  it.each(rendered)("%s 첫머리에 생성물 표시가 있다", (_relative, content) => {
    expect(content.slice(0, 200)).toContain(GENERATED_MARKER);
  });

  it("타입 파일의 요청 본문 · 응답이 zod 스키마의 타입과 같다", () => {
    type Endpoints = typeof ENDPOINTS;
    type Output<S> = S extends z.ZodType ? z.output<S> : null;
    type Input<S> = S extends z.ZodType ? z.input<S> : never;
    type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
    type Mismatch = {
      [K in keyof Endpoints]: Same<Output<Endpoints[K]["response"]>, ApiEndpoints[K]["response"]> extends true
        ? Endpoints[K] extends { body: infer B }
          ? Same<Input<B>, ApiEndpoints[K]["body"]> extends true
            ? never
            : K
          : never
        : K;
    }[keyof Endpoints];
    const mismatch: Mismatch[] = [];
    expectTypeOf(mismatch).toEqualTypeOf<never[]>();
  });
});
