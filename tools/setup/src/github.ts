// gh(GitHub CLI)로 이 레포의 GitHub를 다룬다. Mac·Windows 차이는 command.ts에만 있다.
// npm run setup의 이슈 올리기 · 파트 맞추기와 강사의 npm run checkpoint가 쓴다.
// 이슈의 원본은 GitHub 이슈다. 이 파일은 그것을 읽고 바꾸는 통로일 뿐 상태를 들고 있지 않다.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { capture, findHere } from "./command.ts";
import { StepFailure } from "./report.ts";

export type IssueState = "OPEN" | "CLOSED";

export interface TrackedIssue {
  number: number;
  title: string;
  state: IssueState;
  body: string;
  labels: string[];
}

/** 체크포인트에 담는 이슈 한 장. 이슈 번호는 레포마다 달라서 담지 않고 제목으로 알아본다. */
export interface SnapshotIssue {
  title: string;
  body: string;
  state: IssueState;
  labels: string[];
}

export interface RepoInfo {
  fullName: string;
  isTemplate: boolean;
  hasIssues: boolean;
  /** Use this template으로 만든 레포면 그 강의 레포. 아니면 null */
  template: { fullName: string; cloneUrl: string } | null;
}

/** 이슈를 읽고 바꾸는 쪽. 실제로는 gh, 테스트에서는 메모리 안의 가짜다. */
export interface IssueTracker {
  listIssues(): TrackedIssue[];
  listLabels(): string[];
  createLabel(name: string, color: string): void;
  createIssue(issue: { title: string; body: string; labels: string[] }): void;
  setState(number: number, state: IssueState): void;
}

/** 강의 레포의 릴리스에 체크포인트 이슈 목록을 두고 꺼낸다. */
export interface SnapshotStore {
  download(courseRepo: string, tag: string): SnapshotIssue[];
  upload(courseRepo: string, tag: string, issues: SnapshotIssue[]): void;
}

/** 한 번에 읽는 이슈 수. 이만큼 나오면 다 읽었는지 알 수 없어 멈춘다(올린 이슈를 다시 올리지 않으려면 전부 알아야 한다). */
export const MAX_LISTED = 1000;
export const SNAPSHOT_ASSET = "issues.json";

/** gh 호출이 실패했을 때. GitHub가 잠깐 응답하지 않는 일(HTTP 5xx)이 흔하고, 이 레포의 GitHub 일은 모두 다시 돌려도 같은 결과라서 다시 실행을 안내한다. */
const GH_RETRY_HELP = ["GitHub가 잠시 응답하지 않았을 수 있습니다. 잠시 뒤 같은 명령을 다시 실행하세요. 이미 된 일은 건너뛰고 이어서 합니다."];

const GH_INSTALL_HELP = [
  "GitHub CLI(gh)를 설치하세요. Mac: brew install gh, 다른 OS: https://cli.github.com",
  "설치한 뒤 gh auth login으로 로그인하고 다시 실행하세요.",
];

function parseJson(text: string, what: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new StepFailure(`${what}의 답을 JSON으로 읽지 못했습니다: ${text.slice(0, 200)}`);
  }
}

export class GhClient implements IssueTracker, SnapshotStore {
  readonly #gh: string;
  readonly #cwd: string;

  private constructor(gh: string, cwd: string) {
    this.#gh = gh;
    this.#cwd = cwd;
  }

  /** PATH에서 gh를 찾고 로그인돼 있는지 본다. 없거나 로그인 전이면 할 일과 함께 멈춘다. */
  static connect(cwd: string): GhClient {
    const gh = findHere("gh");
    if (gh === null) throw new StepFailure("PATH에서 gh(GitHub CLI) 명령을 찾지 못했습니다.", GH_INSTALL_HELP);
    const status = capture(gh, ["auth", "status"], { cwd });
    if (status.status !== 0) throw new StepFailure("GitHub에 로그인돼 있지 않습니다.", ["gh auth login을 실행해 로그인한 뒤 다시 실행하세요."]);
    return new GhClient(gh, cwd);
  }

  #run(args: readonly string[], input?: string): string {
    const result = capture(this.#gh, args, { cwd: this.#cwd, input });
    if (result.status !== 0) throw new StepFailure(`gh ${args.slice(0, 2).join(" ")}이 실패했습니다(종료 코드 ${String(result.status)}). ${result.stderr.trim()}`, GH_RETRY_HELP);
    return result.stdout;
  }

  /** 이 폴더의 원격(origin)이 가리키는 GitHub 레포 */
  repo(): RepoInfo {
    const result = capture(this.#gh, ["api", "repos/{owner}/{repo}"], { cwd: this.#cwd });
    if (result.status !== 0) {
      throw new StepFailure(`이 폴더의 원격이 GitHub 레포가 아니거나 열 수 없습니다. ${result.stderr.trim()}`, [
        "강의 레포에서 Use this template으로 내 레포를 만들고, 그 레포를 clone한 폴더에서 실행하세요.",
      ]);
    }
    const raw = parseJson(result.stdout, "gh api repos") as { full_name: string; is_template: boolean; has_issues: boolean; template_repository?: { full_name: string; clone_url: string } | null };
    // GitHub는 템플릿으로 만들지 않은 레포(강의 레포 자신 등)에는 이 칸을 아예 보내지 않는다.
    const template = raw.template_repository ?? null;
    return {
      fullName: raw.full_name,
      isTemplate: raw.is_template,
      hasIssues: raw.has_issues,
      template: template === null ? null : { fullName: template.full_name, cloneUrl: template.clone_url },
    };
  }

  listIssues(): TrackedIssue[] {
    const raw = parseJson(
      this.#run(["issue", "list", "--state", "all", "--limit", String(MAX_LISTED), "--json", "number,title,state,body,labels"]),
      "gh issue list",
    ) as { number: number; title: string; state: IssueState; body: string; labels: { name: string }[] }[];
    if (raw.length >= MAX_LISTED) throw new StepFailure(`이슈가 ${String(MAX_LISTED)}개 이상이라 다 읽었는지 알 수 없습니다.`);
    return raw.map((issue) => ({ ...issue, labels: issue.labels.map((label) => label.name) }));
  }

  listLabels(): string[] {
    const raw = parseJson(this.#run(["label", "list", "--limit", String(MAX_LISTED), "--json", "name"]), "gh label list") as { name: string }[];
    return raw.map((label) => label.name);
  }

  createLabel(name: string, color: string): void {
    this.#run(["label", "create", name, "--color", color, "--force"]);
  }

  createIssue(issue: { title: string; body: string; labels: string[] }): void {
    // 본문은 여러 줄이라 인자가 아니라 표준 입력으로 넘긴다(command.ts의 quoteForCmd).
    this.#run(["issue", "create", "--title", issue.title, "--body-file", "-", ...issue.labels.flatMap((label) => ["--label", label])], issue.body);
  }

  setState(number: number, state: IssueState): void {
    this.#run(["issue", state === "CLOSED" ? "close" : "reopen", String(number)]);
  }

  download(courseRepo: string, tag: string): SnapshotIssue[] {
    const result = capture(this.#gh, ["release", "download", tag, "--repo", courseRepo, "--pattern", SNAPSHOT_ASSET, "--output", "-"], { cwd: this.#cwd });
    if (result.status !== 0) {
      throw new StepFailure(`강의 레포(${courseRepo})에 ${tag} 체크포인트가 없습니다. ${result.stderr.trim()}`, ["그 파트가 공개된 뒤 다시 실행하세요."]);
    }
    return parseJson(result.stdout, `${tag}의 ${SNAPSHOT_ASSET}`) as SnapshotIssue[];
  }

  /** 릴리스가 없으면 만들고, 있으면 이슈 목록만 바꿔 올린다(다시 올려도 같은 결과). 태그는 먼저 올려 둔다. */
  upload(courseRepo: string, tag: string, issues: SnapshotIssue[]): void {
    const file = JSON.stringify(issues, null, 2);
    const exists = capture(this.#gh, ["release", "view", tag, "--repo", courseRepo], { cwd: this.#cwd }).status === 0;
    const dir = mkdtempSync(path.join(os.tmpdir(), "checkpoint-"));
    try {
      const asset = path.join(dir, SNAPSHOT_ASSET);
      writeFileSync(asset, file);
      if (exists) this.#run(["release", "upload", tag, asset, "--clobber", "--repo", courseRepo]);
      else this.#run(["release", "create", tag, asset, "--repo", courseRepo, "--verify-tag", "--title", `${tag} 시작 상태`, "--notes", `npm run setup -- ${tag}로 이 상태에 맞춥니다.`]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
}
