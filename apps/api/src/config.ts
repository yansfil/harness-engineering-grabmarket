// 환경 변수 계약은 여기 한 곳에만 있다. 값은 루트 .env(없으면 기본값)에서 온다. 이미 있는 환경 변수가 .env보다 앞선다.
// 다른 코드는 process.env를 직접 읽지 않고 loadConfig()를 쓴다. 키를 더하면 .env.example도 같이 고친다.
// 그래서 API 서버, 웹 개발 서버(vite.config), db:reset, orders:simulate가 모두 같은 .env를 따른다.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";
import { z } from "zod";

export const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..", "..");

const PortSchema = z.coerce.number().int().min(1024).max(65535);

export const ENV_REGISTRY = {
  API_PORT: {
    requirement: "optional",
    schema: PortSchema,
    fallback: "3001",
    note: "API 서버 포트. 없으면 3001. 웹 개발 서버의 /api 프록시도 이 값을 따른다",
  },
  WEB_PORT: {
    requirement: "optional",
    schema: PortSchema,
    fallback: "5173",
    note: "웹 개발 서버 포트. 없으면 5173",
  },
  DATABASE_PATH: {
    requirement: "optional",
    schema: z.string().min(1),
    fallback: "data/grabmarket.sqlite",
    note: "SQLite 파일 경로(레포 루트 기준 상대 경로 가능). 없으면 data/grabmarket.sqlite",
  },
  APP_MODE: {
    requirement: "optional",
    schema: z.enum(["development", "production"]),
    fallback: "production",
    note: "development면 바깥 시스템 콘솔(/_partners 화면과 /_partners/api)이 열리고 상담원 MCP(/mcp)도 열린다. npm run dev는 development로 띄운다. 없으면 production이고 콘솔 경로는 404",
  },
  PAYMENT_SECRET_KEY: {
    requirement: "optional",
    schema: z.string().regex(/^sk_test_[A-Za-z0-9]{16,}$/),
    fallback: "sk_test_localfakekey00000000",
    note: "가짜 결제사에 보내는 테스트 키. sk_test_ 모양만 받고 실제 결제는 없다. 없으면 이 가짜 기본값을 쓴다",
  },
} as const;

export interface AppConfig {
  apiPort: number;
  webPort: number;
  databasePath: string;
}

export class ConfigError extends Error {
  constructor(problems: string[]) {
    super(`환경 변수가 올바르지 않습니다: ${problems.join(", ")}`);
    this.name = "ConfigError";
  }
}

/**
 * file(기본: 루트 .env)의 값 위에 env를 얹는다. 같은 키는 env가 앞선다.
 * 파일이 없거나 읽을 권한이 없으면(에이전트 샌드박스가 .env를 가린 경우) env 그대로다. 그 밖의 읽기 오류는 그대로 던진다.
 */
export function withEnvFile(env: Record<string, string | undefined>, file: string = path.join(REPO_ROOT, ".env")): Record<string, string | undefined> {
  return { ...readEnvFile(file), ...env };
}

function readEnvFile(file: string): Record<string, string | undefined> {
  if (!existsSync(file)) return {};
  try {
    return parseEnv(readFileSync(file, "utf8"));
  } catch (error) {
    if (error instanceof Error && "code" in error && (error.code === "EPERM" || error.code === "EACCES")) return {};
    throw error;
  }
}

export interface PartnersConfig {
  /** 바깥 시스템 콘솔(/_partners)을 여는지: 개발 모드에서만 */
  consoleEnabled: boolean;
  paymentSecretKey: string;
}

/** 등록된 키를 모두 한 번에 검사한다. 문제가 있으면 키 이름과 문제 종류만 모아서 던진다(값은 싣지 않는다). */
export function loadConfig(env: Record<string, string | undefined> = withEnvFile(process.env)): AppConfig {
  const values = readRegistry(env);
  return {
    apiPort: values.API_PORT as number,
    webPort: values.WEB_PORT as number,
    databasePath: path.resolve(REPO_ROOT, values.DATABASE_PATH as string),
  };
}

/** 바깥 시스템 설정. loadConfig처럼 등록된 키를 모두 검사한다. */
export function loadPartnersConfig(env: Record<string, string | undefined> = withEnvFile(process.env)): PartnersConfig {
  const values = readRegistry(env);
  return { consoleEnabled: values.APP_MODE === "development", paymentSecretKey: values.PAYMENT_SECRET_KEY as string };
}

function readRegistry(env: Record<string, string | undefined>): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  const problems: string[] = [];
  for (const [key, entry] of Object.entries(ENV_REGISTRY)) {
    const raw = env[key] === undefined || env[key] === "" ? entry.fallback : env[key];
    const parsed = entry.schema.safeParse(raw);
    if (parsed.success) values[key] = parsed.data;
    else problems.push(`${key} 형식 오류`);
  }
  if (problems.length > 0) throw new ConfigError(problems);
  return values;
}
