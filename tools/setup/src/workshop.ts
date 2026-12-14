// 실습 도구를 실습 설정 폴더(~/.claude-workshop)에 설치한다. 레포에는 하네스를 두지 않으므로 실습 도구는 사용자 범위에 둔다.
// 원본은 레포 tools/ 아래에 있고, npm run claude가 띄울 때마다 같은 내용으로 다시 맞춘다.
// - harness-check Skill: tools/workshop/skills/harness-check → <설정 폴더>/skills/harness-check (테스트 파일은 빼고 복사)
// - 점검 담당 에이전트: tools/workshop/agents/harness-inspector.md → <설정 폴더>/agents/harness-inspector.md
// - 관찰 Hook(InstructionsLoaded): <설정 폴더>/settings.json에 이 레포의 tools/observer/hooks/instructions-loaded.mjs를 건다.
//   settings.json의 다른 내용은 그대로 두고, 이 Hook 항목만 바꾼다.
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { REPO_ROOT } from "./paths.ts";
import { StepFailure } from "./report.ts";

const SKILL_NAME = "harness-check";
const AGENT_FILE = "harness-inspector.md";
/** 관찰 Hook 항목을 알아보는 표시. 다른 clone이 건 옛 항목도 이 경로로 찾아 바꾼다. */
const OBSERVER_HOOK_PATH = "tools/observer/hooks/instructions-loaded.mjs";

export function observerHookCommand(repoRoot: string = REPO_ROOT): string {
  return `node "${path.join(repoRoot, ...OBSERVER_HOOK_PATH.split("/"))}"`;
}

interface HookEntry {
  type?: unknown;
  command?: unknown;
}

interface HookGroup {
  hooks?: HookEntry[];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isObserverHook(entry: HookEntry): boolean {
  return typeof entry.command === "string" && entry.command.replaceAll("\\", "/").includes(OBSERVER_HOOK_PATH);
}

/** settings 객체에서 관찰 Hook 항목을 지우고 지금 레포의 항목 하나를 건다. 다른 Hook·설정은 그대로다. */
export function withObserverHook(settings: Record<string, unknown>, command: string): Record<string, unknown> {
  const hooks = settings.hooks === undefined ? {} : settings.hooks;
  if (!isObject(hooks)) throw new Error("hooks가 객체가 아닙니다.");
  const current = hooks.InstructionsLoaded === undefined ? [] : hooks.InstructionsLoaded;
  if (!Array.isArray(current)) throw new Error("hooks.InstructionsLoaded가 배열이 아닙니다.");
  const kept = (current as HookGroup[])
    .map((group) => (Array.isArray(group.hooks) ? { ...group, hooks: group.hooks.filter((entry) => !isObserverHook(entry)) } : group))
    .filter((group) => !Array.isArray(group.hooks) || group.hooks.length > 0);
  return { ...settings, hooks: { ...hooks, InstructionsLoaded: [...kept, { hooks: [{ type: "command", command }] }] } };
}

function readSettings(file: string): Record<string, unknown> {
  if (!existsSync(file)) return {};
  const help = [`${file}을 고치거나, 필요 없으면 지운 뒤 다시 npm run claude를 실행하세요.`];
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new StepFailure(`${file}이 올바른 JSON이 아닙니다(${(error as Error).message}). 아무것도 바꾸지 않았습니다.`, help);
  }
  if (!isObject(parsed)) throw new StepFailure(`${file}의 최상위가 객체가 아닙니다. 아무것도 바꾸지 않았습니다.`, help);
  return parsed;
}

/** 실습 도구를 configDir에 설치하고 결과 줄을 돌려준다. settings.json을 읽지 못하면 아무것도 바꾸지 않고 멈춘다. */
export function installWorkshopTools(configDir: string, repoRoot: string = REPO_ROOT): string {
  const settingsFile = path.join(configDir, "settings.json");
  const settings = readSettings(settingsFile);
  let next: Record<string, unknown>;
  try {
    next = withObserverHook(settings, observerHookCommand(repoRoot));
  } catch (error) {
    throw new StepFailure(`${settingsFile}의 Hook 설정을 읽지 못했습니다: ${(error as Error).message} 아무것도 바꾸지 않았습니다.`, [
      `${settingsFile}의 hooks 부분을 고친 뒤 다시 npm run claude를 실행하세요.`,
    ]);
  }

  const workshop = path.join(repoRoot, "tools", "workshop");
  const skillTarget = path.join(configDir, "skills", SKILL_NAME);
  rmSync(skillTarget, { recursive: true, force: true });
  cpSync(path.join(workshop, "skills", SKILL_NAME), skillTarget, { recursive: true, filter: (source) => !source.endsWith(".test.mjs") });
  mkdirSync(path.join(configDir, "agents"), { recursive: true });
  copyFileSync(path.join(workshop, "agents", AGENT_FILE), path.join(configDir, "agents", AGENT_FILE));
  writeFileSync(settingsFile, `${JSON.stringify(next, null, 2)}\n`);
  return `통과 (${SKILL_NAME} Skill, 점검 담당, 관찰 Hook을 ${configDir}에 설치)`;
}
