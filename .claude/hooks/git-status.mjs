// SessionStart Hook: 표준 출력이 세션 컨텍스트에 들어간다.
// 원격에 올리지 않은 커밋과 main에 머지되지 않은 로컬 브랜치를 알려 준다.
import { execFileSync } from "node:child_process";

const LIMIT = 20;
const cwd = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const env = {
  ...process.env,
  GIT_TERMINAL_PROMPT: "0",
  GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND || "ssh -o BatchMode=yes -o ConnectTimeout=5",
  // squash 확인용 commit-tree는 사용자 설정이 없어도 돌아야 한다
  GIT_AUTHOR_NAME: "hook",
  GIT_AUTHOR_EMAIL: "hook@localhost",
  GIT_COMMITTER_NAME: "hook",
  GIT_COMMITTER_EMAIL: "hook@localhost",
};

function git(args, timeout = 10_000) {
  return execFileSync("git", args, { cwd, env, timeout, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

/** 실패(종료 코드 1, 충돌 등)하면 null */
function tryGit(args, timeout) {
  try {
    return git(args, timeout);
  } catch {
    return null;
  }
}

const lines = (text) => (text ? text.split("\n") : []);
const exists = (ref) => tryGit(["rev-parse", "--verify", "--quiet", ref]) !== null;

/** 브랜치의 변경이 squash 등으로 이미 base에 들어가 있는가 */
function contentIn(base, branch) {
  // 브랜치를 지금 머지해도 base가 달라지지 않는다
  if (tryGit(["merge-tree", "--write-tree", base, branch]) === git(["rev-parse", base + "^{tree}"])) return true;
  // base가 그 뒤에 같은 곳을 고친 경우: 브랜치 전체를 커밋 하나로 묶어 같은 패치가 base에 있는지 본다
  const mergeBase = tryGit(["merge-base", base, branch]);
  if (!mergeBase) return false;
  const squashed = git(["commit-tree", branch + "^{tree}", "-p", mergeBase, "-m", "squash check"]);
  return git(["cherry", base, squashed]).startsWith("-");
}

function section(title, rows) {
  const shown = rows.slice(0, LIMIT).map((row) => "- " + row);
  if (rows.length > LIMIT) shown.push(`- … 외 ${rows.length - LIMIT}개`);
  return [`### ${title} (${rows.length})`, ...(rows.length ? shown : ["- 없음"])].join("\n");
}

function report() {
  if (tryGit(["rev-parse", "--is-inside-work-tree"]) !== "true") return "";
  const out = ["## git 작업 현황"];
  const hasRemote = git(["remote"]) !== "";

  // 원격에서 지워진 브랜치를 알려면 prune이 필요하다. 실패해도 마지막 fetch 기준으로 계속한다.
  if (hasRemote && tryGit(["fetch", "--all", "--prune", "--quiet"], 8_000) === null) {
    out.push("원격을 확인하지 못했다. 아래는 마지막 fetch 기준이다.");
  }

  const mains = ["refs/heads/main", "refs/remotes/origin/main"].filter(exists);
  const branches = lines(
    git(["for-each-ref", "--sort=-committerdate", "--format=%(refname:short)%09%(committerdate:short)%09%(upstream)%09%(upstream:track)", "refs/heads"]),
  ).map((line) => {
    const [name, date, upstream, track] = line.split("\t");
    return { name, date, upstream, track };
  });

  const unmerged = [];
  const squashMerged = new Set();
  for (const b of branches) {
    const ref = "refs/heads/" + b.name;
    if (b.name === "main" || mains.length === 0) continue;
    if (mains.some((main) => tryGit(["merge-base", "--is-ancestor", ref, main]) !== null)) continue;
    // main을 upstream으로 둔 브랜치는 자기 원격 브랜치가 있는 것이 아니다
    const ownUpstream = b.upstream && !mains.includes(b.upstream) && b.track !== "[gone]";
    const onRemote = ownUpstream || exists("refs/remotes/origin/" + b.name);
    if (!onRemote && mains.some((main) => contentIn(main, ref))) squashMerged.add(b.name);
    else unmerged.push(b);
  }

  if (hasRemote) {
    const revs = branches.filter((b) => !squashMerged.has(b.name)).map((b) => "refs/heads/" + b.name);
    if (tryGit(["symbolic-ref", "--quiet", "HEAD"]) === null) revs.push("HEAD"); // detached HEAD
    // revs가 비면 git log가 HEAD를 보므로 부르지 않는다
    const commits = revs.length ? lines(git(["log", "--source", "--format=%h%x09%S%x09%s", ...revs, "--not", "--remotes"])) : [];
    out.push(
      section(
        "원격에 올리지 않은 커밋",
        commits.map((line) => {
          const [hash, source, subject] = line.split("\t");
          return `${hash} [${source.replace("refs/heads/", "")}] ${subject}`;
        }),
      ),
    );
  } else {
    out.push("원격 저장소가 없다.");
  }

  if (mains.length === 0) out.push("main 브랜치가 없어 머지 여부는 확인하지 않았다.");
  else out.push(section("main에 머지되지 않은 로컬 브랜치", unmerged.map((b) => `${b.name} (마지막 커밋 ${b.date})`)));

  return out.join("\n\n");
}

try {
  console.log(report());
} catch (error) {
  // 세션 시작은 막지 않는다
  console.log("git 작업 현황을 만들지 못했다: " + String(error.message).split("\n")[0]);
}
