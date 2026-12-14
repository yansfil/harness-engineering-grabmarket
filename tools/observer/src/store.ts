// 세션 기록 폴더를 읽어 세션별 요약을 들고 있는다. 파일에 줄이 붙으면 붙은 바이트만 이어서 읽는다.
// 세션마다 본 대화 파일(<id>.jsonl)과 서브에이전트 폴더(<id>/subagents/)를 함께 본다. 담당이 일하는 동안 본 대화 파일은 그대로라
// 담당 기록만 바뀌어도 그 세션이 바뀐 것으로 알린다.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { compareBranch, findBranches, type BranchLink, type Comparison } from "./branches.ts";
import type { ObserverPaths } from "./config.ts";
import { requestCostUSD } from "./pricing.ts";
import { buildInstructionMap, listInstructionFiles, type InstructionMap } from "./instructions.ts";
import { linkSubagents, SubagentFolder, type LinkedRequest } from "./subagents.ts";
import { TranscriptFile } from "./transcript-file.ts";
import type { SessionCost, UnreadableLine } from "./transcript.ts";

/** 세션 목록에 들고 있는 최대 개수. 넘으면 가장 오래 손대지 않은 세션부터 내려놓는다. */
export const MAX_SESSIONS = 50;

interface TrackedSession {
  main: TranscriptFile;
  subagents: SubagentFolder;
}

export interface SessionSummary {
  id: string;
  /** /rename으로 붙인 이름, 없으면 Claude Code가 지은 이름. 둘 다 없으면 null. */
  name: string | null;
  /** Claude Code가 남긴 세션 비용. 세션이 끝나기 전이면 null. */
  cost: SessionCost | null;
  startedAt: string | null;
  updatedAt: string | null;
  requestCount: number;
  unreadableCount: number;
  branch: BranchLink | null;
}

export interface SessionDetail extends SessionSummary {
  lineCount: number;
  /** 요청마다 공개 가격표로 계산한 추정 비용(costUSD, 모르면 null)을 붙이고, 도구 호출마다 그 호출이 띄운 서브에이전트 기록을 붙인다. */
  requests: (LinkedRequest & { costUSD: number | null })[];
  unreadable: UnreadableLine[];
  /** 개수 상한을 넘어 읽지 않은 서브에이전트 기록 수. */
  subagentsOmitted: number;
}

/** 기록이 없으면(missing) 레포에 지침 파일이 있는지도 함께 준다. 지침 파일이 없으면 읽힐 것도 없어서 기록이 없는 게 맞다. */
export type InstructionResult = { status: "missing"; repoFiles: string[] } | ({ status: "ok"; repoName: string } & InstructionMap);

export class SessionStore {
  readonly #paths: ObserverPaths;
  readonly #repoRoot: string;
  readonly #files = new Map<string, TrackedSession>();
  readonly #instructionSizes = new Map<string, number>();
  #branches = new Map<string, BranchLink>();

  constructor(paths: ObserverPaths, repoRoot: string) {
    this.#paths = paths;
    this.#repoRoot = repoRoot;
  }

  get paths(): ObserverPaths {
    return this.#paths;
  }

  /** 폴더를 다시 보고 바뀐 세션 id를 돌려준다(지침 기록이 바뀐 세션 포함). */
  refresh(): string[] {
    const changed = new Set<string>();
    const present = this.#listSessionFiles();
    for (const id of this.#files.keys()) {
      if (!present.has(id)) {
        this.#files.delete(id);
        this.#instructionSizes.delete(id);
        changed.add(id);
      }
    }
    for (const [id, stat] of present) {
      const session = this.#track(id);
      // 둘 다 읽어야 하므로 ||로 줄이지 않는다.
      const mainChanged = session.main.refresh(stat.size, stat.mtimeMs);
      const subagentsChanged = session.subagents.refresh();
      if (mainChanged || subagentsChanged) changed.add(id);
      const logSize = this.#instructionLogSize(id);
      if (logSize !== (this.#instructionSizes.get(id) ?? -1)) {
        this.#instructionSizes.set(id, logSize);
        changed.add(id);
      }
    }
    if (changed.size > 0) {
      this.#branches = findBranches([...this.#files].map(([id, session]) => ({ id, transcript: session.main.transcript })));
    }
    return [...changed].sort();
  }

  list(): SessionSummary[] {
    return [...this.#files.keys()].map((id) => this.#summary(id)).sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
  }

  detail(id: string): SessionDetail | null {
    const session = this.#files.get(id);
    if (session === undefined) return null;
    const { lineCount, requests, unreadable } = session.main.transcript;
    return {
      ...this.#summary(id),
      lineCount,
      requests: linkSubagents(requests, session.subagents.runs()).map((request) => ({ ...request, costUSD: requestCostUSD(request) })),
      unreadable,
      subagentsOmitted: session.subagents.omitted,
    };
  }

  compare(childId: string): Comparison | null {
    const link = this.#branches.get(childId);
    const child = this.#files.get(childId);
    if (link === undefined || child === undefined) return null;
    const parent = this.#files.get(link.parentId);
    if (parent === undefined) return null;
    return compareBranch(link, childId, parent.main.transcript, child.main.transcript);
  }

  instructions(id: string): InstructionResult | null {
    const session = this.#files.get(id);
    if (session === undefined) return null;
    const logPath = path.join(this.#paths.instructionsDir, `${id}.jsonl`);
    if (!existsSync(logPath)) return { status: "missing", repoFiles: listInstructionFiles(this.#repoRoot) };
    const map = buildInstructionMap(readFileSync(logPath, "utf8"), this.#repoRoot, listInstructionFiles(this.#repoRoot), session.main.transcript.requests);
    return { status: "ok", repoName: path.basename(this.#repoRoot), ...map };
  }

  #summary(id: string): SessionSummary {
    const transcript = this.#files.get(id)?.main.transcript;
    if (transcript === undefined) throw new Error(`unknown session ${id}`);
    return {
      id,
      name: transcript.name,
      cost: transcript.cost,
      startedAt: transcript.startedAt,
      updatedAt: transcript.updatedAt,
      requestCount: transcript.requests.length,
      unreadableCount: transcript.unreadable.length,
      branch: this.#branches.get(id) ?? null,
    };
  }

  #listSessionFiles(): Map<string, { size: number; mtimeMs: number }> {
    const found: { id: string; size: number; mtimeMs: number }[] = [];
    if (!existsSync(this.#paths.projectDir)) return new Map();
    for (const entry of readdirSync(this.#paths.projectDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".jsonl")) continue;
      // 목록을 읽은 뒤 지워진 파일은 없는 것으로 본다.
      const stat = statSync(path.join(this.#paths.projectDir, entry.name), { throwIfNoEntry: false });
      if (stat === undefined) continue;
      found.push({ id: entry.name.slice(0, -".jsonl".length), size: stat.size, mtimeMs: stat.mtimeMs });
    }
    found.sort((a, b) => b.mtimeMs - a.mtimeMs);
    return new Map(found.slice(0, MAX_SESSIONS).map((file) => [file.id, { size: file.size, mtimeMs: file.mtimeMs }]));
  }

  #instructionLogSize(id: string): number {
    const logPath = path.join(this.#paths.instructionsDir, `${id}.jsonl`);
    return existsSync(logPath) ? statSync(logPath).size : -1;
  }

  #track(id: string): TrackedSession {
    let session = this.#files.get(id);
    if (session === undefined) {
      session = {
        main: new TranscriptFile(path.join(this.#paths.projectDir, `${id}.jsonl`), { subagent: false }),
        subagents: new SubagentFolder(path.join(this.#paths.projectDir, id)),
      };
      this.#files.set(id, session);
    }
    return session;
  }
}
