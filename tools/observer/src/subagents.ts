// 서브에이전트(담당) 기록 읽기.
// Claude Code는 담당의 대화를 본 대화 파일이 아니라 <세션 id>/subagents/agent-<id>.jsonl에 따로 쓰고,
// 옆 agent-<id>.meta.json에 담당 종류(agentType)와 그 담당을 띄운 도구 호출 id(toolUseId)를 남긴다(Claude Code 2.1.346에서 확인).
// meta.json은 담당이 시작할 때 생기므로, 담당이 아직 일하는 중에도 toolUseId로 본 대화의 Agent 호출과 이을 수 있다.
// 담당이 다시 띄운 담당도 같은 폴더에 있어 같은 방법으로 잇는다.
// toolUseId가 없는 기록(팀 동료 에이전트처럼 도구 호출로 띄우지 않은 담당)은 이을 호출이 없다.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { TranscriptFile } from "./transcript-file.ts";
import type { Request, ToolCall, UnreadableLine } from "./transcript.ts";

/** 세션 하나에서 읽는 담당 기록 최대 개수. 넘으면 가장 오래 손대지 않은 기록부터 읽지 않고 그 수를 omitted로 알린다. */
export const MAX_SUBAGENTS = 100;

export interface SubagentRun {
  agentId: string;
  /** 담당 종류(meta.json의 agentType, 예: payment-matcher). */
  agentType: string | null;
  /**
   * 담당이 일한 시간: 담당 기록의 첫 줄부터 마지막 줄까지. 백그라운드로 띄운 담당은 Agent 호출이 「띄웠다」는 답을 곧바로 받아
   * 호출 시간이 담당의 일한 시간과 다르다. 포그라운드 담당은 두 값이 거의 같다(실측 7.68초 · 7.64초). 시각이 있는 줄이 없으면 null.
   */
  durationMs: number | null;
  requests: Request[];
  unreadable: UnreadableLine[];
}

export type LinkedToolCall = ToolCall & {
  /** 이 호출이 띄운 담당의 기록. 담당을 띄우지 않았거나 기록을 찾지 못했으면 null. */
  subagent: LinkedRun | null;
};
export type LinkedRequest = Omit<Request, "tools"> & { tools: LinkedToolCall[] };
export type LinkedRun = Omit<SubagentRun, "requests"> & { requests: LinkedRequest[] };

interface Meta {
  toolUseId: string | null;
  agentType: string | null;
}

interface TrackedAgent {
  file: TranscriptFile;
  meta: Meta | null;
  /** 마지막으로 읽은 meta.json의 크기·수정 시각. 없으면 null. */
  metaStamp: string | null;
  metaWarned: boolean;
}

const AGENT_FILE = /^agent-(.+)\.jsonl$/;

/** 세션 하나의 subagents/ 폴더. 파일에 줄이 붙으면 붙은 바이트만 이어서 읽는다. */
export class SubagentFolder {
  readonly #dir: string;
  readonly #agents = new Map<string, TrackedAgent>();
  #omitted = 0;

  /** sessionDir: <프로젝트 폴더>/<세션 id>. */
  constructor(sessionDir: string) {
    this.#dir = path.join(sessionDir, "subagents");
  }

  /** 개수 상한(MAX_SUBAGENTS)을 넘어 읽지 않은 담당 기록 수. */
  get omitted(): number {
    return this.#omitted;
  }

  /** 폴더를 다시 본다. 담당 기록이나 meta.json이 바뀌었으면 true. */
  refresh(): boolean {
    const present = this.#list();
    let changed = false;
    for (const id of this.#agents.keys()) {
      if (!present.has(id)) {
        this.#agents.delete(id);
        changed = true;
      }
    }
    for (const [id, stat] of present) {
      let agent = this.#agents.get(id);
      if (agent === undefined) {
        agent = { file: new TranscriptFile(path.join(this.#dir, `agent-${id}.jsonl`), { subagent: true }), meta: null, metaStamp: null, metaWarned: false };
        this.#agents.set(id, agent);
      }
      if (agent.file.refresh(stat.size, stat.mtimeMs)) changed = true;
      if (this.#readMeta(id, agent)) changed = true;
    }
    return changed;
  }

  /** 담당을 띄운 도구 호출 id → 그 담당의 기록. */
  runs(): Map<string, SubagentRun> {
    const runs = new Map<string, SubagentRun>();
    for (const [agentId, agent] of this.#agents) {
      if (agent.meta?.toolUseId == null) continue;
      const { requests, unreadable, startedAt, updatedAt } = agent.file.transcript;
      const durationMs = startedAt === null || updatedAt === null ? null : Math.max(0, Date.parse(updatedAt) - Date.parse(startedAt));
      runs.set(agent.meta.toolUseId, { agentId, agentType: agent.meta.agentType, durationMs, requests, unreadable });
    }
    return runs;
  }

  #list(): Map<string, { size: number; mtimeMs: number }> {
    if (!existsSync(this.#dir)) {
      this.#omitted = 0;
      return new Map();
    }
    const found: { id: string; size: number; mtimeMs: number }[] = [];
    for (const entry of readdirSync(this.#dir, { withFileTypes: true })) {
      const id = entry.isFile() ? AGENT_FILE.exec(entry.name)?.[1] : undefined;
      if (id === undefined) continue;
      // 목록을 읽은 뒤 지워진 파일은 없는 것으로 본다.
      const stat = statSync(path.join(this.#dir, entry.name), { throwIfNoEntry: false });
      if (stat !== undefined) found.push({ id, size: stat.size, mtimeMs: stat.mtimeMs });
    }
    found.sort((a, b) => b.mtimeMs - a.mtimeMs);
    this.#omitted = Math.max(0, found.length - MAX_SUBAGENTS);
    return new Map(found.slice(0, MAX_SUBAGENTS).map((file) => [file.id, { size: file.size, mtimeMs: file.mtimeMs }]));
  }

  /** meta.json이 생기거나 바뀌었으면 다시 읽는다. 바뀌었으면 true. */
  #readMeta(id: string, agent: TrackedAgent): boolean {
    const metaPath = path.join(this.#dir, `agent-${id}.meta.json`);
    const stat = statSync(metaPath, { throwIfNoEntry: false });
    const stamp = stat === undefined ? null : `${stat.size}:${stat.mtimeMs}`;
    if (stamp === agent.metaStamp) return false;
    if (stat === undefined) {
      agent.meta = null;
      agent.metaStamp = null;
      return true;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(metaPath, "utf8"));
    } catch (error) {
      // 쓰는 중인 파일을 읽었을 수 있어 다음에 다시 읽는다. 계속 깨져 있으면 이 담당은 도구 호출과 잇지 못한다.
      if (!agent.metaWarned) console.warn("[viewer] 서브에이전트 meta.json을 읽지 못했어요", metaPath, error instanceof Error ? error.message : error);
      agent.metaWarned = true;
      return false;
    }
    const record = typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
    agent.meta = {
      toolUseId: typeof record.toolUseId === "string" ? record.toolUseId : null,
      agentType: typeof record.agentType === "string" ? record.agentType : null,
    };
    agent.metaStamp = stamp;
    return true;
  }
}

/** 도구 호출마다 그 호출이 띄운 담당의 기록을 붙인다. 담당 안에서 부른 도구 호출에도 같은 방법으로 붙인다. */
export function linkSubagents(requests: readonly Request[], runs: ReadonlyMap<string, SubagentRun>): LinkedRequest[] {
  // 기록이 꼬여 담당이 자기를 띄운 호출을 다시 품어도 한 번만 붙여 끝없이 돌지 않게 한다.
  const linked = new Set<string>();
  const link = (list: readonly Request[]): LinkedRequest[] =>
    list.map((request) => ({
      ...request,
      tools: request.tools.map((tool): LinkedToolCall => {
        const run = linked.has(tool.id) ? undefined : runs.get(tool.id);
        if (run === undefined) return { ...tool, subagent: null };
        linked.add(tool.id);
        return { ...tool, subagent: { ...run, requests: link(run.requests) } };
      }),
    }));
  return link(requests);
}
