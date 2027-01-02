import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseEnv } from "node:util";
import { describe, expect, it } from "vitest";
import { ENV_REGISTRY, loadConfig, REPO_ROOT, withEnvFile } from "../apps/api/src/config.ts";

describe("환경 변수 계약", () => {
  it(".env.example은 주석 없이 ENV_REGISTRY의 키를 모두 값과 함께 둔다(setup이 복사한 .env가 그대로 쓰인다)", () => {
    const example = readFileSync(path.join(REPO_ROOT, ".env.example"), "utf8");
    expect(example.split("\n").filter((line) => line.trim().startsWith("#"))).toEqual([]);
    const values = parseEnv(example);
    expect(Object.keys(values).sort()).toEqual(Object.keys(ENV_REGISTRY).sort());
    for (const [key, spec] of Object.entries(ENV_REGISTRY)) expect(spec.schema.safeParse(values[key]).success, key).toBe(true);
  });

  it("apps·packages 코드는 config.ts 밖에서 process.env를 읽지 않는다", () => {
    const offenders: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === "node_modules" || entry.name === "dist") continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith(".test.ts") && readFileSync(full, "utf8").includes("process.env")) {
          offenders.push(path.relative(REPO_ROOT, full));
        }
      }
    };
    walk(path.join(REPO_ROOT, "apps"));
    walk(path.join(REPO_ROOT, "packages"));
    expect(offenders).toEqual([path.join("apps", "api", "src", "config.ts")]);
  });

  it("값은 .env에서 읽고, 같은 키가 이미 환경 변수에 있으면 그 값이 앞서며, .env가 없으면 기본값을 쓴다", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "env-contract-"));
    try {
      const envFile = path.join(dir, ".env");
      writeFileSync(envFile, "API_PORT=3911\nWEB_PORT=5911\nDATABASE_PATH=data/other.sqlite\n");

      expect(loadConfig(withEnvFile({}, envFile))).toEqual({ apiPort: 3911, webPort: 5911, databasePath: path.join(REPO_ROOT, "data", "other.sqlite") });
      expect(loadConfig(withEnvFile({ API_PORT: "4100" }, envFile)).apiPort).toBe(4100);
      expect(loadConfig(withEnvFile({}, path.join(dir, "missing.env")))).toEqual({ apiPort: 3001, webPort: 5173, databasePath: path.join(REPO_ROOT, "data", "grabmarket.sqlite") });

      // 읽을 권한이 없는 .env(샌드박스가 가린 경우)는 없는 것과 같다. 그 밖의 읽기 오류는 던진다.
      chmodSync(envFile, 0o000);
      expect(loadConfig(withEnvFile({}, envFile)).apiPort).toBe(3001);
      expect(() => withEnvFile({}, dir)).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
