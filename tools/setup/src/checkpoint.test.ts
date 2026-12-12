// 체크포인트 테스트: 강의 레포(bare)와 강사 · 수강생 레포를 따로 만들어 진짜 git으로 돌린다. GitHub(이슈 · 릴리스)만 메모리 안의 가짜다.
// 기대값은 checkpoint.ts 머리말의 약속에서 왔다: 수강생 파일이 강사 커밋과 똑같아지고, 내 작업은 커밋으로 남고, 이슈는 체크포인트와 같아지고, 다시 돌려도 그대로다.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { applyCheckpoint, makeCheckpoint, saveWork, seedIssues, syncIssues } from "./checkpoint.ts";
import type { IssueState, IssueTracker, SnapshotIssue, SnapshotStore, TrackedIssue } from "./github.ts";
import { draftOf, loadSeedIssues } from "./issue-seed.ts";

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

/** 커밋할 수 있는 새 레포. 이 컴퓨터의 git 설정(서명 등)에 기대지 않게 레포 안에 정한다. */
function repoWith(dir: string, files: Record<string, string>): string {
  git(path.dirname(dir), "init", "-q", "-b", "main", dir);
  for (const [key, value] of [["user.name", "t"], ["user.email", "t@example.com"], ["commit.gpgsign", "false"], ["core.autocrlf", "false"]]) git(dir, "config", key ?? "", value ?? "");
  for (const [file, content] of Object.entries(files)) writeFileSync(path.join(dir, file), content);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "template");
  return dir;
}

/** 레포 하나의 GitHub 이슈 · 라벨. 진짜 gh처럼 없는 라벨을 단 이슈는 만들지 못한다. */
class FakeTracker implements IssueTracker {
  readonly issues: TrackedIssue[] = [];
  readonly labels: string[] = [];

  listIssues(): TrackedIssue[] {
    return this.issues.map((issue) => ({ ...issue, labels: [...issue.labels] }));
  }

  listLabels(): string[] {
    return [...this.labels];
  }

  createLabel(name: string): void {
    if (!this.labels.includes(name)) this.labels.push(name);
  }

  createIssue({ title, body, labels }: { title: string; body: string; labels: string[] }): void {
    const unknown = labels.find((label) => !this.labels.includes(label));
    if (unknown !== undefined) throw new Error(`없는 라벨: ${unknown}`);
    this.issues.push({ number: this.issues.length + 1, title, body, labels: [...labels], state: "OPEN" });
  }

  setState(number: number, state: IssueState): void {
    const issue = this.issues.find((item) => item.number === number);
    if (issue === undefined) throw new Error(`없는 이슈 #${String(number)}`);
    issue.state = state;
  }

  add(title: string, state: IssueState, labels: string[] = []): void {
    for (const label of labels) this.createLabel(label);
    this.createIssue({ title, body: `${title} 본문`, labels });
    this.setState(this.issues.length, state);
  }

  states(): Record<string, IssueState> {
    return Object.fromEntries(this.issues.map((issue) => [issue.title, issue.state]));
  }
}

class FakeStore implements SnapshotStore {
  readonly releases = new Map<string, SnapshotIssue[]>();

  download(courseRepo: string, tag: string): SnapshotIssue[] {
    const issues = this.releases.get(`${courseRepo}#${tag}`);
    if (issues === undefined) throw new Error(`${courseRepo}에 ${tag}가 없습니다`);
    return issues;
  }

  upload(courseRepo: string, tag: string, issues: SnapshotIssue[]): void {
    this.releases.set(`${courseRepo}#${tag}`, issues);
  }
}

const COURSE = "teacher/grabmarket";
const TEMPLATE = { "a.txt": "base\n", ".gitignore": ".env\n" };

/** 강의 레포와, 그것을 템플릿으로 만든 강사 · 수강생 레포. 세 레포의 기록은 서로 이어져 있지 않다(템플릿은 커밋 하나로 복사한다). */
function classroom(): { course: string; teacher: string; student: string } {
  const root = mkdtempSync(path.join(os.tmpdir(), "checkpoint-test-"));
  temps.push(root);
  const course = path.join(root, "course.git");
  git(root, "init", "-q", "--bare", course);
  return { course, teacher: repoWith(path.join(root, "teacher"), TEMPLATE), student: repoWith(path.join(root, "student"), TEMPLATE) };
}

describe("강의 이슈 올리기", () => {
  it("빈 레포에 36개를 GM-001부터 라벨과 함께 올리고, 다시 돌리면 하나도 더 올리지 않는다", () => {
    const tracker = new FakeTracker();
    const drafts = loadSeedIssues().map(draftOf);

    expect(seedIssues(tracker, drafts)).toBe("36개 올림");
    expect(tracker.issues.map((issue) => issue.title.slice(0, 6))).toEqual(drafts.map((draft) => draft.title.slice(0, 6)));
    expect(seedIssues(tracker, drafts)).toBe("이미 36개 있음, 건너뜀");
    expect(tracker.issues).toHaveLength(36);
  });
});

describe("파트 체크포인트", () => {
  it("강사가 올린 part2로 맞추면 수강생 파일이 강사 커밋과 똑같아지고, 내 작업과 무시하는 파일은 남고, 다시 돌려도 그대로다", () => {
    const { course, teacher, student } = classroom();
    writeFileSync(path.join(teacher, "a.txt"), "v2\n");
    writeFileSync(path.join(teacher, "CLAUDE.md"), "# 지도\n");
    git(teacher, "add", "-A");
    git(teacher, "commit", "-q", "-m", "part1 녹화");
    const teacherGh = new FakeTracker();
    const store = new FakeStore();
    makeCheckpoint({ repo: teacher, courseRepo: COURSE, courseUrl: course, tag: "part2", tracker: teacherGh, store });

    writeFileSync(path.join(student, "a.txt"), "mine\n");
    writeFileSync(path.join(student, "notes.txt"), "내 메모\n");
    writeFileSync(path.join(student, ".env"), "KEEP=1\n");

    expect(saveWork(student, "part2")).toContain("바뀐 파일 2개를 커밋해 둠");
    expect(applyCheckpoint(student, course, "part2")).toContain("part2 상태로 맞춤");

    expect(git(student, "rev-parse", "HEAD^{tree}")).toBe(git(teacher, "rev-parse", "HEAD^{tree}"));
    expect(readFileSync(path.join(student, ".env"), "utf8")).toBe("KEEP=1\n");
    expect(git(student, "show", "HEAD~1:notes.txt")).toBe("내 메모");
    expect(git(student, "status", "--porcelain")).toBe("");

    const commits = git(student, "rev-list", "--count", "HEAD");
    expect(saveWork(student, "part2")).toBe("저장할 변경 없음");
    expect(applyCheckpoint(student, course, "part2")).toContain("이미 part2 상태");
    expect(git(student, "rev-list", "--count", "HEAD")).toBe(commits);
  });

  it("강사가 체크포인트를 다시 올리면 태그가 새 커밋으로 옮겨지고, 수강생은 다음에 맞출 때 새 상태를 받는다", () => {
    const { course, teacher, student } = classroom();
    const store = new FakeStore();
    makeCheckpoint({ repo: teacher, courseRepo: COURSE, courseUrl: course, tag: "part2", tracker: new FakeTracker(), store });
    applyCheckpoint(student, course, "part2");
    writeFileSync(path.join(teacher, "fix.txt"), "고침\n");
    git(teacher, "add", "-A");
    git(teacher, "commit", "-q", "-m", "part1 끝 고침");

    makeCheckpoint({ repo: teacher, courseRepo: COURSE, courseUrl: course, tag: "part2", tracker: new FakeTracker(), store });
    applyCheckpoint(student, course, "part2");

    expect(readFileSync(path.join(student, "fix.txt"), "utf8")).toBe("고침\n");
  });

  it("강사 레포에 커밋하지 않은 변경이 있으면 아무것도 올리지 않는다", () => {
    const { course, teacher } = classroom();
    writeFileSync(path.join(teacher, "a.txt"), "draft\n");
    const store = new FakeStore();

    expect(() => makeCheckpoint({ repo: teacher, courseRepo: COURSE, courseUrl: course, tag: "part2", tracker: new FakeTracker(), store })).toThrow("커밋하지 않은 변경이 1개");
    expect(git(path.dirname(course), "--git-dir", course, "tag")).toBe("");
    expect(store.releases.size).toBe(0);
  });

  it("아직 없는 체크포인트로 맞추려 하면 파트 공개 뒤에 다시 하라고 하고 파일을 바꾸지 않는다", () => {
    const { course, student } = classroom();
    const before = git(student, "rev-parse", "HEAD");

    expect(() => applyCheckpoint(student, course, "part3")).toThrow("part3 체크포인트를 받지 못했습니다");
    expect(git(student, "rev-parse", "HEAD")).toBe(before);
  });

  it("수강생 이슈를 체크포인트와 같게 맞춘다: 없는 것은 만들고, 열림 · 닫힘을 맞추고, 체크포인트에 없는 내 이슈는 닫기만 하며, 다시 돌리면 바꾸지 않는다", () => {
    const { course, teacher } = classroom();
    const teacherGh = new FakeTracker();
    teacherGh.add("GM-001 내 주문 목록에 상태 필터", "CLOSED", ["feature"]);
    teacherGh.add("GM-002 내 포인트 내역에 기간 필터", "OPEN", ["feature"]);
    teacherGh.add("GM-005-1 환불 요청 기록", "OPEN", ["slice"]);
    const store = new FakeStore();
    makeCheckpoint({ repo: teacher, courseRepo: COURSE, courseUrl: course, tag: "part2", tracker: teacherGh, store });
    const studentGh = new FakeTracker();
    studentGh.add("GM-001 내 주문 목록에 상태 필터", "OPEN", ["feature"]);
    studentGh.add("GM-002 내 포인트 내역에 기간 필터", "CLOSED", ["feature"]);
    studentGh.add("내가 만든 조각", "OPEN");

    expect(syncIssues(studentGh, store.download(COURSE, "part2"))).toBe("만듦 1 · 닫음 2 · 다시 엶 1");

    expect(studentGh.states()).toEqual({
      "GM-001 내 주문 목록에 상태 필터": "CLOSED",
      "GM-002 내 포인트 내역에 기간 필터": "OPEN",
      "내가 만든 조각": "CLOSED",
      "GM-005-1 환불 요청 기록": "OPEN",
    });
    expect(studentGh.issues.find((issue) => issue.title.startsWith("GM-005-1"))?.labels).toEqual(["slice"]);
    expect(syncIssues(studentGh, store.download(COURSE, "part2"))).toBe("이미 같음");
  });
});
