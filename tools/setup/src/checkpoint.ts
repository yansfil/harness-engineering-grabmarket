// 이슈 올리기와 파트 체크포인트. git과 이슈 통로(github.ts)만 쓰고, 화면 줄은 setup.ts · make-checkpoint.ts가 찍는다.
//
// 체크포인트 하나 = 강의 레포의 태그 partN(그 파트를 시작하는 코드) + 같은 이름의 릴리스에 올린 issues.json(그때의 GitHub 이슈).
//   강사: npm run checkpoint -- part2   내 레포의 지금 커밋을 태그로, 지금 이슈를 issues.json으로 강의 레포에 올린다.
//   수강생: npm run setup -- part2      지금 작업을 커밋해 두고, 파일과 이슈를 체크포인트와 같게 맞춘다.
// 어느 쪽도 지우지 않는다: 내 작업은 커밋으로 기록에 남고, 체크포인트에 없는 내 이슈는 닫기만 한다. 몇 번 돌려도 같은 결과다.
import { capture } from "./command.ts";
import { type IssueDraft, issueKey, labelColor } from "./issue-seed.ts";
import type { IssueTracker, SnapshotIssue, SnapshotStore } from "./github.ts";
import { StepFailure } from "./report.ts";

export const CHECKPOINT_NAME = /^part\d+$/;

function git(repo: string, args: readonly string[]): string {
  const result = capture("git", args, { cwd: repo });
  if (result.status !== 0) throw new StepFailure(`git ${args.join(" ")}이 실패했습니다. ${result.stderr.trim()}`);
  return result.stdout.trim();
}

function changedFiles(repo: string): string[] {
  return git(repo, ["status", "--porcelain"])
    .split("\n")
    .filter((line) => line.trim() !== "");
}

function short(repo: string, ref: string): string {
  return git(repo, ["rev-parse", "--short", ref]);
}

/** 커밋하려면 이름 · 메일이 있어야 한다. 없으면 정하는 법을 보이고 멈춘다. */
function requireIdentity(repo: string): void {
  for (const key of ["user.name", "user.email"]) {
    if (capture("git", ["config", key], { cwd: repo }).stdout.trim() === "") {
      throw new StepFailure(`git ${key}가 정해져 있지 않아 커밋할 수 없습니다.`, ['git config --global user.name "이름"', 'git config --global user.email "메일 주소"', "정한 뒤 다시 실행하세요."]);
    }
  }
}

/** 바뀐 파일(새 파일 포함, git이 무시하는 파일 제외)이 있으면 지금 브랜치에 커밋해 둔다. */
export function saveWork(repo: string, tag: string): string {
  const changed = changedFiles(repo);
  if (changed.length === 0) return "저장할 변경 없음";
  requireIdentity(repo);
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "--no-verify", "-q", "-m", `${tag} 시작 상태로 맞추기 전 작업 저장`]);
  return `바뀐 파일 ${String(changed.length)}개를 커밋해 둠 (${short(repo, "HEAD")})`;
}

/**
 * 강의 레포의 태그를 받아 파일을 그 상태와 똑같이 바꾸고 커밋 하나로 남긴다. 기록은 이어지므로 push도 평소처럼 된다.
 * git이 무시하는 파일(.env · data · node_modules)은 그대로 둔다. 이미 같으면 커밋하지 않는다.
 */
export function applyCheckpoint(repo: string, courseUrl: string, tag: string): string {
  if (changedFiles(repo).length > 0) throw new StepFailure("커밋하지 않은 변경이 남아 있습니다. 작업 저장 단계가 먼저 돌아야 합니다.");
  const fetched = capture("git", ["fetch", "--no-tags", "-q", courseUrl, `refs/tags/${tag}`], { cwd: repo });
  if (fetched.status !== 0) throw new StepFailure(`강의 레포에서 ${tag} 체크포인트를 받지 못했습니다. ${fetched.stderr.trim()}`, ["그 파트가 공개된 뒤 다시 실행하세요."]);
  const checkpoint = short(repo, "FETCH_HEAD");
  git(repo, ["read-tree", "-u", "--reset", "FETCH_HEAD"]);
  if (capture("git", ["diff", "--cached", "--quiet"], { cwd: repo }).status === 0) return `이미 ${tag} 상태 (${checkpoint})`;
  requireIdentity(repo);
  git(repo, ["commit", "--no-verify", "-q", "-m", `${tag} 시작 상태로 맞춤 (강의 레포 ${checkpoint})`]);
  return `${tag} 상태로 맞춤 (강의 레포 ${checkpoint}, 내 커밋 ${short(repo, "HEAD")})`;
}

function ensureLabels(tracker: IssueTracker, names: readonly string[]): void {
  const existing = new Set(tracker.listLabels());
  for (const name of new Set(names)) if (!existing.has(name)) tracker.createLabel(name, labelColor(name));
}

/** 강의 이슈 중 아직 없는 것(GM 번호로 알아봄)만 번호 순으로 올린다. 빈 레포에 처음 올리면 #1이 GM-001이다. */
export function seedIssues(tracker: IssueTracker, drafts: readonly IssueDraft[]): string {
  const present = new Set(tracker.listIssues().map((issue) => issueKey(issue.title)));
  const missing = drafts.filter((draft) => !present.has(issueKey(draft.title)));
  if (missing.length === 0) return `이미 ${String(drafts.length)}개 있음, 건너뜀`;
  ensureLabels(tracker, missing.flatMap((draft) => draft.labels));
  for (const draft of missing) {
    tracker.createIssue(draft);
    console.log(`  올림: ${draft.title}`);
  }
  return `${String(missing.length)}개 올림${missing.length < drafts.length ? ` (이미 있던 ${String(drafts.length - missing.length)}개는 그대로)` : ""}`;
}

/** 내 레포의 이슈를 체크포인트 이슈와 같게: 없는 것은 만들고, 열림 · 닫힘을 맞추고, 체크포인트에 없는 열린 이슈는 닫는다. */
export function syncIssues(tracker: IssueTracker, snapshot: readonly SnapshotIssue[]): string {
  const titles = new Set(snapshot.map((issue) => issue.title));
  const known = new Set(tracker.listIssues().map((issue) => issue.title));
  const missing = snapshot.filter((issue) => !known.has(issue.title));
  ensureLabels(tracker, missing.flatMap((issue) => issue.labels));
  for (const issue of missing) tracker.createIssue(issue);

  let closed = 0;
  let reopened = 0;
  const seen = new Set<string>();
  for (const issue of tracker.listIssues().sort((a, b) => a.number - b.number)) {
    const wanted = titles.has(issue.title) && !seen.has(issue.title) ? snapshot.find((item) => item.title === issue.title)?.state : "CLOSED";
    seen.add(issue.title);
    if (wanted === undefined || wanted === issue.state) continue;
    tracker.setState(issue.number, wanted);
    if (wanted === "CLOSED") closed += 1;
    else reopened += 1;
  }
  if (missing.length + closed + reopened === 0) return "이미 같음";
  return `만듦 ${String(missing.length)} · 닫음 ${String(closed)} · 다시 엶 ${String(reopened)}`;
}

/** 강사용: 지금 커밋을 강의 레포의 태그로(이미 있으면 옮김), 지금 이슈를 그 릴리스의 issues.json으로 올린다. */
export function makeCheckpoint(options: { repo: string; courseRepo: string; courseUrl: string; tag: string; tracker: IssueTracker; store: SnapshotStore }): string {
  const { repo, courseRepo, courseUrl, tag, tracker, store } = options;
  const changed = changedFiles(repo);
  if (changed.length > 0) throw new StepFailure(`커밋하지 않은 변경이 ${String(changed.length)}개 있습니다. 체크포인트는 커밋한 것만 담습니다.`, ["커밋한 뒤 다시 실행하세요."]);
  git(repo, ["push", "--force", "-q", courseUrl, `HEAD:refs/tags/${tag}`]);
  const issues = tracker
    .listIssues()
    .sort((a, b) => a.number - b.number)
    .map(({ title, body, state, labels }) => ({ title, body, state, labels }));
  store.upload(courseRepo, tag, issues);
  return `${courseRepo}의 ${tag}: 커밋 ${short(repo, "HEAD")}, 이슈 ${String(issues.length)}개 (닫힘 ${String(issues.filter((issue) => issue.state === "CLOSED").length)})`;
}
