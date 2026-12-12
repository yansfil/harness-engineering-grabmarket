// 강의 이슈(tools/setup/issues/GM-*.md)를 읽어 GitHub 이슈 모양으로 만든다. npm run setup이 수강생 레포에 처음 한 번 올린다.
// 이슈의 원본은 올린 뒤의 GitHub 이슈다. 이 파일들은 처음 올릴 내용일 뿐 상태를 들고 있지 않다.
// 앞머리는 `---`로 둘러싼 아주 작은 YAML 부분집합만 읽는다.
//   key: 값            한 줄 값(따옴표로 감싼 값은 JSON 문자열로 읽는다)
//   key: [a, b]        인라인 목록(빈 목록은 [])
//   key:               다음 줄들의 `  - 항목`이 목록이다
// 틀린 파일은 조용히 건너뛰지 않고 어느 파일의 무엇이 틀렸는지 적어 던진다.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export const SEED_DIR = path.join(import.meta.dirname, "..", "issues");

const KINDS = ["feature", "tech-debt", "ops", "policy", "cs-report"] as const;
const SIZES = ["S", "M", "L", "XL"] as const;
/** open: 맡길 수 있음, needs-decision: 사람이 정해야 해서 멈춰야 함 */
const STATUSES = ["open", "needs-decision"] as const;
const KEYS = ["id", "title", "kind", "from", "touches", "depends_on", "size", "status"] as const;
const LIST_KEYS = new Set<string>(["touches", "depends_on"]);
const ID_PATTERN = /^GM-\d{3}$/;

export interface SeedIssue {
  id: string;
  title: string;
  kind: (typeof KINDS)[number];
  from: string;
  touches: string[];
  depends_on: string[];
  size: (typeof SIZES)[number];
  status: (typeof STATUSES)[number];
  body: string;
}

/** GitHub에 올릴 이슈 한 장 */
export interface IssueDraft {
  title: string;
  body: string;
  labels: string[];
}

function fail(file: string, message: string): never {
  throw new Error(`${file}: ${message}`);
}

function scalar(raw: string, file: string, where: string): string {
  const text = raw.trim();
  if (!text.startsWith('"')) return text;
  try {
    return JSON.parse(text) as string;
  } catch {
    return fail(file, `${where}: 따옴표로 감싼 값이 올바른 JSON 문자열이 아닙니다: ${text}`);
  }
}

function oneOf<T extends string>(values: readonly T[], value: string, file: string, key: string): T {
  if (!(values as readonly string[]).includes(value)) fail(file, `${key}는 ${values.join(", ")} 중 하나여야 합니다: ${value}`);
  return value as T;
}

/** 이슈 파일 한 장을 읽는다. 앞머리 규칙을 어기면 던진다. */
export function parseIssue(text: string, file: string): SeedIssue {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  if (lines[0] !== "---") fail(file, "첫 줄이 `---`가 아닙니다. 앞머리가 필요합니다.");
  const end = lines.indexOf("---", 1);
  if (end === -1) fail(file, "앞머리를 닫는 `---`가 없습니다.");

  const values = new Map<string, string>();
  const lists = new Map<string, string[]>();
  let listKey: string | null = null;
  for (const [offset, line] of lines.slice(1, end).entries()) {
    const where = `앞머리 ${String(offset + 2)}번째 줄`;
    if (line.trim() === "") continue;
    const item = /^\s+-\s+(.*)$/.exec(line);
    if (item) {
      if (listKey === null) fail(file, `${where}: 목록 항목이 어느 키에도 속하지 않습니다.`);
      lists.get(listKey)?.push(scalar(item[1] ?? "", file, where));
      continue;
    }
    const pair = /^([a-z_]+):\s*(.*)$/.exec(line);
    if (!pair) fail(file, `${where}: \`키: 값\` 모양이 아닙니다: ${line}`);
    const key = pair[1] ?? "";
    const value = pair[2] ?? "";
    if (!(KEYS as readonly string[]).includes(key)) fail(file, `${where}: 알 수 없는 키 ${key}. 쓸 수 있는 키: ${KEYS.join(", ")}`);
    if (values.has(key) || lists.has(key)) fail(file, `${where}: ${key}가 두 번 나옵니다.`);
    listKey = null;
    if (LIST_KEYS.has(key)) {
      if (value === "") {
        lists.set(key, []);
        listKey = key;
      } else if (value.startsWith("[") && value.endsWith("]")) {
        const inner = value.slice(1, -1).trim();
        lists.set(key, inner === "" ? [] : inner.split(",").map((part) => scalar(part, file, where)));
      } else {
        fail(file, `${where}: ${key}는 목록이어야 합니다.`);
      }
    } else {
      if (value === "") fail(file, `${where}: ${key}가 비어 있습니다.`);
      values.set(key, scalar(value, file, where));
    }
  }

  const value = (key: string): string => values.get(key) ?? fail(file, `앞머리에 ${key}가 없습니다.`);
  const list = (key: string): string[] => lists.get(key) ?? fail(file, `앞머리에 ${key}가 없습니다.`);
  const id = value("id");
  if (!ID_PATTERN.test(id)) fail(file, `id는 GM-001 모양이어야 합니다: ${id}`);
  if (path.basename(file, ".md") !== id) fail(file, `파일 이름과 id가 다릅니다: ${id}`);
  const touches = list("touches");
  if (touches.length === 0) fail(file, "touches가 비어 있습니다.");
  const dependsOn = list("depends_on");
  for (const dep of dependsOn) if (!ID_PATTERN.test(dep)) fail(file, `depends_on에 이슈 번호가 아닌 값이 있습니다: ${dep}`);
  return {
    id,
    title: value("title"),
    kind: oneOf(KINDS, value("kind"), file, "kind"),
    from: value("from"),
    touches,
    depends_on: dependsOn,
    size: oneOf(SIZES, value("size"), file, "size"),
    status: oneOf(STATUSES, value("status"), file, "status"),
    body: lines.slice(end + 1).join("\n").trim(),
  };
}

/** 폴더의 GM-*.md를 번호 순으로 읽는다. 번호가 겹치거나 없는 번호에 기대면 던진다. */
export function loadSeedIssues(dir: string = SEED_DIR): SeedIssue[] {
  const files = readdirSync(dir)
    .filter((name) => /^GM-.*\.md$/.test(name))
    .sort();
  const issues = files.map((name) => parseIssue(readFileSync(path.join(dir, name), "utf8"), name));
  const ids = new Set<string>();
  for (const issue of issues) {
    if (ids.has(issue.id)) throw new Error(`${issue.id}가 두 파일에 있습니다.`);
    ids.add(issue.id);
  }
  for (const issue of issues) {
    for (const dep of issue.depends_on) if (!ids.has(dep)) throw new Error(`${issue.id}: depends_on의 ${dep}에 해당하는 이슈가 없습니다.`);
  }
  return issues;
}

/** 제목 맨 앞의 GM 번호. 수강생 레포에 이미 올라간 이슈를 알아보는 열쇠다. */
export function issueKey(title: string): string | null {
  return /^(GM-\d{3})(?:\s|$)/.exec(title)?.[1] ?? null;
}

/** 라벨 이름과 색. 처음 이슈를 올릴 때 없는 라벨만 만든다. */
export function labelColor(name: string): string {
  if (name === "needs-decision") return "d93f0b";
  if (name.startsWith("size:")) return "c5def5";
  if (name.startsWith("from:")) return "ededed";
  return "0e8a16";
}

/** 이슈 파일을 GitHub 이슈 한 장으로. 고칠 곳과 먼저 끝나야 하는 이슈는 본문 끝에 적는다. */
export function draftOf(issue: SeedIssue): IssueDraft {
  const meta = [`- 고칠 곳: ${issue.touches.map((touch) => `\`${touch}\``).join(", ")}`];
  if (issue.depends_on.length > 0) meta.push(`- 먼저 끝나야 하는 이슈: ${issue.depends_on.join(", ")}`);
  const labels = [issue.kind, `size:${issue.size}`, `from:${issue.from}`];
  if (issue.status === "needs-decision") labels.push("needs-decision");
  return { title: `${issue.id} ${issue.title}`, body: `${issue.body}\n\n---\n\n${meta.join("\n")}\n`, labels };
}
