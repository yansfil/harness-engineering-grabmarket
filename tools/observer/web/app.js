// 세션 뷰어 화면. 빌드 없이 브라우저가 바로 읽는다.
// 서버(tools/observer/src/server.ts)의 JSON API를 읽고, /events(SSE)로 기록이 바뀌었다는 알림을 받으면 그 부분만 다시 읽는다.
// --export로 만든 파일에서는 window.OBSERVER_SNAPSHOT에 미리 담긴 자료를 쓴다.
//
// 화면은 한 장이다. 가로축은 요청 순서이고, 한 칸이 요청 하나다.
// 질문 · 이벤트 · 모델 · 컨텍스트 · Thinking · 도구 · 지침 · Hook이 같은 칸을 공유하며 가로로 스크롤된다.
// 왼쪽 줄 이름은 스크롤해도 붙어 있고, 고른 요청은 아래 카드에서 입력 · 출력 · 도구 · Hook · 지침으로 풀어 보인다.
/* global window, document, fetch, EventSource, getComputedStyle, setInterval, clearInterval */

const snapshot = window.OBSERVER_SNAPSHOT ?? null;
const app = document.getElementById("app");
const live = document.getElementById("live");
const pick = document.getElementById("pick");
const pickMenu = document.getElementById("pickmenu");
const modeBox = document.getElementById("mode");
const modelChip = document.getElementById("model");
const controls = document.getElementById("ctl");
const playButton = document.getElementById("play");
const kpis = document.getElementById("kpis");
const tip = document.getElementById("tip");

const style = getComputedStyle(document.documentElement);
const token = (name) => style.getPropertyValue(name).trim();
const C = {
  ink: token("--color-ink"),
  ink2: token("--color-ink-2"),
  ink3: token("--color-ink-3"),
  line: token("--color-line"),
  hair: token("--line-soft"),
  ground: token("--color-ground"),
  pale: token("--ctx-pale"),
  tool: token("--ctx-added"),
  talk: token("--ctx-talk"),
  block: token("--color-danger"),
  doc: token("--doc"),
  hook: token("--hook"),
  think: token("--think"),
};

const REASONS = {
  session_start: "세션 시작",
  nested_traversal: "하위 폴더 진입",
  path_glob_match: "경로 규칙 일치",
  include: "@ 가져오기",
  compact: "압축 뒤 다시 읽음",
};
const REASONS_SHORT = {
  session_start: "세션 시작",
  nested_traversal: "폴더 진입",
  path_glob_match: "경로 규칙",
  include: "@ 가져오기",
  compact: "압축 뒤",
};

const state = {
  sessions: null,
  configDir: "",
  selectedId: null,
  /** 사람이 세션을 고르기 전에는 가장 최근 세션을 따라간다. */
  followLatest: true,
  detail: null,
  compare: null,
  /** 갈라진 세션은 먼저 원본과의 비교를 보여 준다. */
  compareMode: true,
  selectedRequest: null,
  /** 사람이 요청을 고르기 전에는 마지막 요청을 따라간다. */
  followRequest: true,
  instructions: null,
  loadError: null,
  menuOpen: false,
};

function esc(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

async function api(path) {
  if (snapshot !== null) {
    if (path in snapshot.responses) return snapshot.responses[path];
    throw new Error("내보낸 기록에 없는 자료예요");
  }
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok) throw new Error(`${path} ${response.status}`);
  return response.json();
}

const shortId = (id) => id.slice(0, 6);
const sessionName = (session) => session.name ?? `세션 ${shortId(session.id)}`;
const baseName = (file) => file.split("/").at(-1);
const pad = (n) => String(n).padStart(2, "0");
function clock(iso) {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
function day(iso) {
  const d = new Date(iso);
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const num = (n) => Math.round(n).toLocaleString("ko-KR");
/** 1.2k처럼 줄여 쓴다. 부호는 호출하는 쪽이 붙인다. */
function fmt(n) {
  const a = Math.abs(n);
  return a >= 1000 ? `${(a / 1000).toFixed(1)}k` : String(a);
}
const usd = (value, digits = 2) => `$${value.toFixed(digits)}`;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
/** 글자 폭 어림(한글 11.6px, 그 밖 6.4px, 11.5px 글자 기준). SVG 글자가 칸을 넘는지 미리 가늠하는 데 쓴다. */
const textWidth = (s) => [...s].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 0x2e80 ? 11.6 : 6.4), 0);

/** 지침 경로를 칸 너비에 맞춘다. 홈 폴더는 ~로 줄이고, 그래도 길면 파일 이름은 남기고 앞쪽을 …로 줄인다. */
function fitPath(path, maxPx) {
  const short = path.replace(/^\/(?:Users|home)\/[^/]+\//, "~/").replace(/^[A-Za-z]:\\Users\\[^\\]+\\/, "~\\");
  if (textWidth(short) <= maxPx) return short;
  // 폴더 경계에서 먼저 줄인다(…/rules/a.md). 그래도 길면 글자 단위로.
  // 레포 밖 파일은 ~/를 남겨 레포 안 같은 이름 파일과 헷갈리지 않게 한다.
  const home = short.startsWith("~/") ? "~/" : "";
  const parts = short.slice(home.length).split("/");
  for (let k = 1; k < parts.length; k += 1) {
    const tail = `${home}…/${parts.slice(k).join("/")}`;
    if (textWidth(tail) <= maxPx) return tail;
  }
  for (let cut = 1; cut < short.length; cut += 1) {
    const tail = `…${short.slice(cut)}`;
    if (textWidth(tail) <= maxPx) return tail;
  }
  return `…${short.split(/[\\/]/).at(-1)}`;
}

/** 요청에 실려 간 컨텍스트(새 입력 + 캐시 쓰기 + 캐시 읽기). 출력은 다음 요청의 컨텍스트로 넘어가므로 여기에 넣지 않는다. */
const contextOf = (request) => request.tokens.input + request.tokens.cacheWrite + request.tokens.cacheRead;

function toolNames(request) {
  if (request === undefined) return "없음";
  if (request.tools.length === 0) return request.reply ? "응답" : "도구 없음";
  const counts = new Map();
  for (const tool of request.tools) counts.set(tool.name, (counts.get(tool.name) ?? 0) + 1);
  return [...counts].map(([name, count]) => (count > 1 ? `${name} ×${count}` : name)).join(" · ");
}

// ── 자료 읽기 ─────────────────────────────────────────

async function loadSessions() {
  const body = await api("/api/sessions");
  state.sessions = body.sessions;
  state.configDir = body.configDir;
  const ids = new Set(state.sessions.map((session) => session.id));
  if (state.selectedId !== null && !ids.has(state.selectedId)) {
    state.selectedId = null;
    state.followLatest = true;
  }
  if (state.followLatest) state.selectedId = state.sessions[0]?.id ?? null;
}

async function loadSelected() {
  state.detail = null;
  state.compare = null;
  state.instructions = null;
  const id = state.selectedId;
  if (id === null) return;
  const summary = state.sessions.find((session) => session.id === id);
  const [detail, instructions, compare] = await Promise.all([
    api(`/api/sessions/${id}`),
    api(`/api/sessions/${id}/instructions`),
    summary?.branch ? api(`/api/sessions/${id}/compare`) : Promise.resolve(null),
  ]);
  if (state.selectedId !== id) return;
  state.detail = detail;
  state.instructions = instructions;
  state.compare = compare;
  const last = detail.requests.at(-1);
  const gone = state.selectedRequest !== null && !detail.requests.some((request) => request.index === state.selectedRequest);
  if (state.followRequest || gone) state.selectedRequest = last?.index ?? null;
}

async function refreshAll() {
  try {
    await loadSessions();
    await loadSelected();
    state.loadError = null;
  } catch (error) {
    state.loadError = error.message;
  }
  render();
}

// ── Hook ──────────────────────────────────────────────

const HOOK_OUTCOME = { ok: "통과", blocked: "막음", error: "오류" };

/** Hook이 언제 돌았는지를 쉬운 말로. name은 "이벤트:대상"(예: PreToolUse:Edit, SessionStart:startup). */
const HOOK_WHEN = {
  SessionStart: () => "세션을 열 때",
  UserPromptSubmit: () => "질문을 보낼 때",
  PreToolUse: (target) => `${target} 하기 전`,
  PostToolUse: (target) => `${target} 한 뒤`,
  PostToolUseFailure: (target) => `${target} 실패한 뒤`,
  PermissionRequest: (target) => `${target} 권한을 물을 때`,
  Stop: () => "답을 끝낼 때",
  SubagentStart: () => "서브에이전트를 띄울 때",
  SubagentStop: () => "서브에이전트가 끝날 때",
  PreCompact: () => "대화를 압축하기 전",
  Setup: () => "설정할 때",
};
/** 이벤트 뒤에 도구 이름이 붙는 Hook. 줄을 도구마다 나눈다. */
const TOOL_HOOKS = new Set(["PreToolUse", "PostToolUse", "PostToolUseFailure", "PermissionRequest"]);
const HOOK_ORDER = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PermissionRequest", "PostToolUse", "PostToolUseFailure", "SubagentStart", "SubagentStop", "PreCompact", "Stop"];
/** 표준 출력이 Claude의 맥락에 들어가는 이벤트. 나머지는 막을 때만 Claude에게 글이 간다. */
const HOOK_TO_CONTEXT = new Set(["SessionStart", "UserPromptSubmit"]);

const hookTarget = (hook) => hook.name.slice(hook.event.length + 1);
const hookWhen = (hook) => HOOK_WHEN[hook.event]?.(hookTarget(hook)) ?? hook.name;
/** 글이 컨텍스트로 들어가는 Hook(into) · 도구를 통과시키거나 막는 Hook(gate) · 끝난 뒤 도는 Hook(after). */
function hookRole(event) {
  if (HOOK_TO_CONTEXT.has(event)) return "into";
  return event === "PreToolUse" || event === "PermissionRequest" ? "gate" : "after";
}
function hookKey(hook) {
  const target = hookTarget(hook);
  return TOOL_HOOKS.has(hook.event) && target !== "" ? `${hook.event}:${target}` : hook.event;
}
const isBad = (hook) => hook.outcome !== "ok";
const putsContext = (hook) => HOOK_TO_CONTEXT.has(hook.event) && hook.outcome === "ok" && hook.output !== null;

// ── 도구: 도구마다 아이콘, 색은 범주 ──────────────────

const CATS = {
  read: { label: "읽기", color: token("--cat-read"), members: ["Read", "Grep", "Glob"] },
  edit: { label: "고치기", color: token("--cat-edit"), members: ["Edit", "Write", "NotebookEdit"] },
  run: { label: "실행", color: token("--cat-run"), members: ["Bash"] },
  agent: { label: "서브에이전트", color: token("--cat-agent"), members: ["Agent"] },
  skill: { label: "Skill 불러옴", color: token("--cat-skill"), members: ["Skill"] },
  mcp: { label: "MCP", color: token("--cat-mcp"), members: ["mcp__server__tool"] },
  web: { label: "웹", color: token("--cat-web"), members: ["WebFetch", "WebSearch"] },
  other: { label: "기타", color: token("--cat-other"), members: ["TodoWrite", "AskUserQuestion"] },
};
const TOOL_SPEC = {
  Read: ["page", "read"], Grep: ["magnifier", "read"], Glob: ["folderstar", "read"], LS: ["folder", "read"], NotebookRead: ["page", "read"],
  Edit: ["pencil", "edit"], MultiEdit: ["pencil", "edit"], Write: ["pagePlus", "edit"], NotebookEdit: ["pencil", "edit"],
  Bash: ["terminal", "run"], Agent: ["robot", "agent"], Task: ["robot", "agent"], Skill: ["book", "skill"],
  WebFetch: ["globe", "web"], WebSearch: ["globeSearch", "web"], TodoWrite: ["checklist", "other"], AskUserQuestion: ["bubble", "other"],
};
function toolSpec(name) {
  const spec = name.startsWith("mcp__") ? ["plug", "mcp"] : (TOOL_SPEC[name] ?? ["dots", "other"]);
  return { icon: spec[0], cat: spec[1] };
}
function toolLabel(name) {
  if (name.startsWith("mcp__")) {
    const parts = name.split("__");
    return `${parts[1]} · ${parts.slice(2).join("__")}`;
  }
  if (name === "Skill") return "Skill 불러옴";
  if (name === "Agent" || name === "Task") return "서브에이전트";
  return name;
}
/** 도구 이름에 부른 대상을 붙인다: 「Skill 불러옴 · reconcile-payments」, 「서브에이전트 · payment-matcher」. */
function toolTitle(tool) {
  const target = tool.target ?? tool.subagent?.agentType ?? null;
  return target === null ? toolLabel(tool.name) : `${toolLabel(tool.name)} · ${target}`;
}
/** 서브에이전트가 일한 요청에서 부른 도구를 차례대로. */
const runTools = (run) => run.requests.flatMap((request) => request.tools);
/**
 * 서브에이전트의 토큰: 마지막 요청의 컨텍스트와 출력. 담당이 끝날 때 Claude Code가 보이는 토큰 수
 * (「Done (2 tool uses · 4.0k tokens)」)와 같은 셈이다.
 */
function runTokens(run) {
  const last = run.requests.at(-1);
  return last === undefined ? null : { context: contextOf(last), output: last.tokens.output, total: contextOf(last) + last.tokens.output };
}

/** 아이콘 모양. 칩 안에 흰 선으로 그린다. (x, y)는 중심, u는 한 변의 절반에 가까운 단위. */
function iconInner(icon, x, y, u, sw) {
  const stroke = `fill="none" stroke="#fff" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"`;
  const pt = (a, b) => `${(x + a * u).toFixed(2)} ${(y + b * u).toFixed(2)}`;
  const poly = (points, close) => `<path d="M${points.map((p) => pt(p[0], p[1])).join("L")}${close ? "Z" : ""}" ${stroke}/>`;
  const circle = (a, b, r, filled) => `<circle cx="${(x + a * u).toFixed(2)}" cy="${(y + b * u).toFixed(2)}" r="${(r * u).toFixed(2)}" ${filled ? 'fill="#fff"' : stroke}/>`;
  const ellipse = (a, b, rx, ry) => `<ellipse cx="${(x + a * u).toFixed(2)}" cy="${(y + b * u).toFixed(2)}" rx="${(rx * u).toFixed(2)}" ry="${(ry * u).toFixed(2)}" ${stroke}/>`;
  const page = (dx) => poly([[-0.55 + dx, -0.85], [0.15 + dx, -0.85], [0.6 + dx, -0.4], [0.6 + dx, 0.85], [-0.55 + dx, 0.85]], true);
  switch (icon) {
    case "page": return page(0) + poly([[-0.3, 0.05], [0.35, 0.05]]) + poly([[-0.3, 0.42], [0.35, 0.42]]);
    case "magnifier": return circle(-0.15, -0.15, 0.52) + poly([[0.24, 0.24], [0.8, 0.8]]);
    case "folder": return poly([[-0.8, -0.55], [-0.2, -0.55], [0, -0.3], [0.8, -0.3], [0.8, 0.65], [-0.8, 0.65]], true);
    case "folderstar": return poly([[-0.8, -0.6], [-0.2, -0.6], [0, -0.35], [0.8, -0.35], [0.8, 0.65], [-0.8, 0.65]], true) + poly([[0, 0], [0, 0.48]]) + poly([[-0.22, 0.1], [0.22, 0.38]]) + poly([[0.22, 0.1], [-0.22, 0.38]]);
    case "pencil": return poly([[-0.75, 0.75], [-0.5, 0.15], [0.4, -0.75], [0.8, -0.35], [-0.1, 0.55], [-0.75, 0.75]], true);
    case "pagePlus": return page(-0.15) + poly([[0.15, 0.3], [0.85, 0.3]]) + poly([[0.5, -0.05], [0.5, 0.65]]);
    case "terminal": return poly([[-0.75, -0.55], [-0.1, 0], [-0.75, 0.55]]) + poly([[0.1, 0.6], [0.8, 0.6]]);
    case "robot": return poly([[-0.7, -0.35], [0.7, -0.35], [0.7, 0.7], [-0.7, 0.7]], true) + poly([[0, -0.35], [0, -0.8]]) + circle(-0.27, 0.1, 0.13, true) + circle(0.27, 0.1, 0.13, true) + poly([[-0.25, 0.45], [0.25, 0.45]]);
    case "book": return poly([[0, -0.55], [-0.8, -0.4], [-0.8, 0.6], [0, 0.75], [0.8, 0.6], [0.8, -0.4]], true) + poly([[0, -0.55], [0, 0.75]]);
    case "plug": return poly([[-0.55, -0.05], [0.55, -0.05], [0.55, 0.3], [0, 0.62], [-0.55, 0.3]], true) + poly([[-0.25, -0.05], [-0.25, -0.7]]) + poly([[0.25, -0.05], [0.25, -0.7]]) + poly([[0, 0.62], [0, 0.92]]);
    case "globe": return circle(0, 0, 0.78) + ellipse(0, 0, 0.32, 0.78) + poly([[-0.78, 0], [0.78, 0]]);
    case "globeSearch": return circle(-0.12, -0.12, 0.62) + poly([[-0.74, -0.12], [0.5, -0.12]]) + ellipse(-0.12, -0.12, 0.25, 0.62) + poly([[0.34, 0.34], [0.85, 0.85]]);
    case "checklist": return [-0.55, 0, 0.55].map((b) => circle(-0.62, b, 0.12, true) + poly([[-0.3, b], [0.8, b]])).join("");
    case "bubble": return poly([[-0.8, -0.65], [0.8, -0.65], [0.8, 0.25], [0, 0.25], [-0.4, 0.75], [-0.4, 0.25], [-0.8, 0.25]], true) + `<text x="${x.toFixed(2)}" y="${(y + u * 0.13).toFixed(2)}" text-anchor="middle" font-size="${(u * 1.15).toFixed(1)}" font-weight="700" fill="#fff" stroke="none">?</text>`;
    default: return circle(-0.6, 0, 0.17, true) + circle(0, 0, 0.17, true) + circle(0.6, 0, 0.17, true);
  }
}
/** 범주 색 칩 안에 도구 아이콘. red면 Hook이 막은 도구. */
function iconChip(icon, cat, x, y, size, red) {
  const half = size / 2;
  return `<rect x="${(x - half).toFixed(2)}" y="${(y - half).toFixed(2)}" width="${size}" height="${size}" rx="${Math.max(2.5, size / 4.5)}" fill="${red ? C.block : CATS[cat].color}"/>${iconInner(icon, x, y, half * 0.62, Math.max(1.1, size / 11))}`;
}
function toolSvg(name, size, red) {
  const spec = toolSpec(name);
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${iconChip(spec.icon, spec.cat, size / 2, size / 2, size, red)}</svg>`;
}

// ── 한 세션을 그리기 좋게 다듬기 ─────────────────────

/** 실행되지 못한 호출: Hook이 막았거나, 권한 규칙(deny)이 막았거나, 확인 창에서 사람이 거절했다. */
const stopped = (tool) => Boolean(tool.blockedBy || tool.deniedBy);
const stopTag = (tool) => (tool.deniedBy === "rule" ? "권한 규칙이 막음" : tool.deniedBy === "person" ? "사람이 거절" : "Hook이 막음");
const stopWords = (tool) => (tool.deniedBy === "rule" ? "권한 규칙이 막은 말" : tool.deniedBy === "person" ? "사람이 거절한 말" : "Hook이 막은 말");

/** 이번 요청에 더해진 것의 원인: 처음, 대화 압축, 막힌 호출의 말(Hook · 권한 규칙 · 사람), 지난 요청의 도구 결과, 그 밖의 대화. */
function causeOf(requests, ctx, i) {
  if (i === 0) return { kind: "start" };
  const previous = requests[i - 1];
  if (ctx[i] < ctx[i - 1]) return { kind: "compact", amount: ctx[i - 1] - ctx[i] };
  const blocked = previous.tools.find(stopped);
  if (blocked !== undefined) return { kind: "block", tool: blocked };
  if (previous.tools.length > 0) return { kind: "tool", tools: previous.tools };
  return { kind: "talk", reply: previous.reply };
}
const causeColor = (cause) => (cause.kind === "block" ? C.block : cause.kind === "tool" ? C.tool : C.talk);

/** 지침 파일을 처음 실린 순서로(안 읽힌 파일은 뒤). 기록이 없거나 파일이 없으면 note에 이유를 단다. */
function prepareInstructions(instructions) {
  if (instructions === null) return { files: [], note: null };
  if (instructions.status !== "ok") {
    const note =
      instructions.repoFiles.length === 0
        ? "이 레포에는 아직 지침 파일(CLAUDE.md · .claude/rules)이 없어요. 그래서 실린 지침도 없어요."
        : `지침 파일 ${instructions.repoFiles.length}개가 있지만 이 세션의 읽기 기록이 없어요. npm run claude로 시작한 세션만 기록돼요.`;
    return { files: [], note };
  }
  const files = instructions.files.map((file) => ({
    path: file.path,
    loads: file.loads.map((load) => ({ at: load.afterRequest, reason: load.reason, trigger: load.trigger })),
  }));
  const firstAt = (file) => file.loads[0]?.at ?? Number.POSITIVE_INFINITY;
  files.sort((a, b) => firstAt(a) - firstAt(b) || a.path.localeCompare(b.path));
  return { files, note: null };
}

const MAX_HOOK_LANES = 8;

function prepare(detail, instructions) {
  const R = detail.requests;
  const n = R.length;
  const ctx = R.map(contextOf);
  const cr = R.map((r) => r.tokens.cacheRead);
  const cw = R.map((r) => r.tokens.cacheWrite);
  const inp = R.map((r) => r.tokens.input);
  const cause = R.map((_, i) => causeOf(R, ctx, i));
  // 첫 요청이 아니고 캐시 읽기가 0이면 캐시 미스. 압축 직후는 캐시를 새로 쓰는 게 당연해서 뺀다.
  const miss = R.map((_, i) => i > 0 && cr[i] === 0 && cause[i].kind !== "compact");
  const turnAt = [];
  let turns = 0;
  for (const r of R) {
    if (r.prompt) turns += 1;
    turnAt.push(turns);
  }
  const compacts = cause.flatMap((c, i) => (c.kind === "compact" ? [i] : []));
  const { files: instrFiles, note: instrNote } = prepareInstructions(instructions);
  const loaded = instrFiles.filter((f) => f.loads.some((l) => l.at < n));
  const unloaded = instrFiles.filter((f) => !f.loads.some((l) => l.at < n));

  // Hook 줄: 종류(이벤트, 도구 Hook은 도구까지)마다 한 줄. 너무 많으면 뒤쪽을 한 줄로 묶는다.
  const kinds = new Map();
  for (const r of R) for (const h of r.hooks) if (!kinds.has(hookKey(h))) kinds.set(hookKey(h), h);
  const orderOf = (key) => {
    const at = HOOK_ORDER.indexOf(key.split(":")[0]);
    return at === -1 ? HOOK_ORDER.length : at;
  };
  let hookLanes = [...kinds.entries()]
    .map(([key, h]) => ({ key, role: hookRole(h.event), label: hookWhen(h), rest: false }))
    .sort((a, b) => orderOf(a.key) - orderOf(b.key) || a.key.localeCompare(b.key));
  let overflow = new Set();
  if (hookLanes.length > MAX_HOOK_LANES) {
    overflow = new Set(hookLanes.slice(MAX_HOOK_LANES - 1).map((lane) => lane.key));
    hookLanes = [...hookLanes.slice(0, MAX_HOOK_LANES - 1), { key: "기타 Hook", role: "after", label: `그 밖의 ${overflow.size}종`, rest: true }];
  }
  const laneOf = (h) => (overflow.has(hookKey(h)) ? "기타 Hook" : hookKey(h));
  for (const lane of hookLanes) {
    const hs = R.flatMap((r) => r.hooks.filter((h) => laneOf(h) === lane.key));
    const bad = hs.filter(isBad).length;
    if (lane.role === "gate") lane.counts = [{ t: `통과 ${hs.length - bad}` }, ...(bad > 0 ? [{ t: `막음 ${bad}`, bad: true }] : [])];
    else if (lane.role === "into") lane.counts = [{ t: `글 넣음 ${hs.filter((h) => h.output !== null).length}` }];
    else lane.counts = [{ t: `${hs.length}번` }, ...(bad > 0 ? [{ t: `막음 ${bad}`, bad: true }] : [])];
  }

  // 모델 · effort가 이어지는 구간
  const runs = [];
  R.forEach((r, i) => {
    const last = runs.at(-1);
    if (last !== undefined && last.model === r.model && last.effort === r.effort) last.to = i;
    else runs.push({ model: r.model, effort: r.effort, from: i, to: i });
  });

  // 칸 하나에 놓이는 사건들
  const events = [];
  R.forEach((r, i) => {
    const before = R[i - 1];
    if (r.prompt) events.push({ i, kind: "turn", label: `질문 ${turnAt[i]} · ${i + 1}` });
    if (cause[i].kind === "compact") events.push({ i, kind: "compact", label: `압축 · ${i + 1}` });
    if (miss[i]) events.push({ i, kind: "miss", label: `캐시 미스 · ${i + 1}` });
    const denied = r.tools.filter((tool) => tool.deniedBy);
    if (denied.length > 0) events.push({ i, kind: "deny", label: `${denied.some((tool) => tool.deniedBy === "rule") ? "권한 규칙이 막음" : "사람이 거절"} · ${i + 1}` });
    if (before !== undefined) {
      const modelChanged = r.model !== null && before.model !== null && r.model !== before.model;
      const effortChanged = r.effort !== null && before.effort !== null && r.effort !== before.effort;
      if (modelChanged || effortChanged) events.push({ i, kind: "model", label: `${modelChanged ? "모델" : "effort"} 변경 · ${i + 1}` });
    }
  });

  // 질문 하나에서 다음 질문 앞까지의 추정 비용. 추정 비용이 하나도 없으면 null.
  const turnCost = {};
  R.forEach((r, i) => {
    if (!r.prompt) return;
    let sum = 0;
    let any = false;
    for (let k = i; k < n && (k === i || !R[k].prompt); k += 1) {
      const cost = R[k].costUSD;
      if (cost !== null && cost !== undefined) {
        sum += cost;
        any = true;
      }
    }
    turnCost[i] = any ? sum : null;
  });

  let hooks = 0;
  let blockedN = 0;
  for (const r of R) for (const h of r.hooks) {
    hooks += 1;
    if (isBad(h)) blockedN += 1;
  }
  // 권한 규칙이 막았거나 사람이 거절한 호출 수
  const deniedN = R.reduce((n, r) => n + r.tools.filter((tool) => tool.deniedBy).length, 0);
  const sumCr = cr.reduce((a, b) => a + b, 0);
  const sumCtx = ctx.reduce((a, b) => a + b, 0);
  const peak = Math.max(...ctx);
  return {
    R, n, ctx, cr, cw, inp, cause, miss, turnAt, compacts, loaded, unloaded, instrFiles, instrNote, hookLanes, laneOf, runs, events, turnCost,
    evRows: events.some((e) => e.kind !== "turn") ? 2 : 1,
    hasThinking: R.some((r) => r.thinkingTokens !== null),
    hooks, blockedN, deniedN, peak, cacheShare: sumCtx === 0 ? 0 : sumCr / sumCtx, missN: miss.filter(Boolean).length,
  };
}

/** 이 요청 전에 실린 지침(afterRequest가 i-1이면 요청 i에 실린다). */
const activeAt = (M, file, i) => file.loads.some((l) => l.at <= i && !M.compacts.some((c) => c > l.at && c <= i));
const injectAt = (M, i) => M.R[i].hooks.some(putsContext);

// ── 글리프(Hook · 이벤트) ────────────────────────────

function hookGlyph(role, hook, x, y, k) {
  const t = `transform="translate(${x} ${y}) scale(${k})"`;
  if (isBad(hook)) return `<g ${t}><circle r="7.5" fill="${C.block}"/><path d="M-2.6-2.6L2.6 2.6M2.6-2.6L-2.6 2.6" stroke="#fff" stroke-width="1.8"/></g>`;
  if (role === "into") {
    if (hook.output !== null) return `<g ${t}><circle r="6.5" fill="${C.hook}"/><path d="M0-3V3M-2.6 .6L0 3.2 2.6 .6" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></g>`;
    return `<g ${t}><circle r="4.2" fill="#fff" stroke="${C.hook}" stroke-width="1.6"/></g>`;
  }
  if (role === "gate") return `<g ${t}><circle r="6" fill="#fff" stroke="${C.hook}" stroke-width="1.5"/><path d="M-2.6 .2L-.7 2.2 2.8-1.9" fill="none" stroke="${C.hook}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></g>`;
  return `<g ${t}><rect x="-5" y="-5" width="10" height="10" rx="2.2" fill="#fff" stroke="${C.hook}" stroke-width="1.6"/><rect x="-1.8" y="-1.8" width="3.6" height="3.6" rx="1" fill="${C.hook}"/></g>`;
}
const sampleHook = { outcome: "ok", output: "x" };
const hookSvg = (role, hook) => `<svg width="22" height="22" viewBox="-11 -11 22 22">${hookGlyph(role, hook, 0, 0, 1.25)}</svg>`;

// ── 차트 ─────────────────────────────────────────────

/** 현재 보이는 세션의 다듬은 자료, 그린 크기, 고른 칸. render()가 세션을 그릴 때마다 새로 채운다. */
let M = null;
let G = null;
let OV = null;
let hover = null;
let pinned = 0;
let timer = null;
let replay = false;
let expanded = new Set();
/** 세션을 갈아끼우면 가로 스크롤을 처음으로 돌리기 위해 마지막에 그린 세션을 기억한다. */
let mountedId = null;

const GUTTER = 262;
const MIN_CELL = 32;
const MAX_CELL = 300;
const GROUP_MIN = 6;
const scroller = () => document.getElementById("scroll");

function instructionRows() {
  const rows = [];
  if (M.instrNote !== null) return [{ type: "note" }];
  if (M.loaded.length > GROUP_MIN) {
    for (const [kind, label] of [["claude", "CLAUDE.md 계열"], ["rules", ".claude/rules"]]) {
      const members = M.loaded.filter((f) => (f.path.includes(".claude/rules/") ? "rules" : "claude") === kind);
      if (members.length === 0) continue;
      rows.push({ type: "group", key: `g:${kind}`, label, files: members });
      if (expanded.has(`g:${kind}`)) for (const file of members) rows.push({ type: "member", files: [file], file });
    }
  } else for (const file of M.loaded) rows.push({ type: "file", files: [file], file });
  if (M.unloaded.length > 0) {
    rows.push({ type: "unloaded", key: "unloaded", label: `안 읽힌 지침 ${M.unloaded.length}개`, files: [] });
    if (expanded.has("unloaded")) for (const file of M.unloaded) rows.push({ type: "unread", files: [], file });
  }
  return rows;
}

/** 도구 칸: 도구마다 자기 아이콘, 칸에 다 들어가는 만큼만 놓고 나머지는 겹치지 않는 "+N" 칩 하나로. */
function toolCell(tools, w, px, cy) {
  const uniq = [];
  for (const tool of tools) {
    const spec = toolSpec(tool.name);
    let entry = uniq.find((q) => q.icon === spec.icon);
    if (entry === undefined) {
      entry = { icon: spec.icon, cat: spec.cat, blocked: false };
      uniq.push(entry);
    }
    if (stopped(tool)) entry.blocked = true;
  }
  const size = w < 40 ? 13.5 : Math.min(17, 13.5 + (w - 40) / 12);
  const pitch = size + (w < 40 ? 1.5 : 2.5);
  const slots = Math.max(2, Math.floor((w - 2) / pitch));
  let show = uniq;
  let chip = "";
  if (!(tools.length === uniq.length && uniq.length <= slots)) {
    if (uniq.length === 1) chip = `×${tools.length}`;
    else {
      show = uniq.slice(0, Math.max(1, Math.min(uniq.length, slots - 1)));
      chip = `+${tools.length - show.length}`;
    }
  }
  const units = show.length + (chip === "" ? 0 : 1);
  const x0 = px - ((units - 1) * pitch) / 2;
  let out = show.map((entry, k) => iconChip(entry.icon, entry.cat, x0 + k * pitch, cy, size, entry.blocked)).join("");
  if (chip !== "") {
    const cx = x0 + show.length * pitch;
    const hiddenBlocked = tools.some((t) => stopped(t) && !show.some((e) => e.icon === toolSpec(t.name).icon));
    out += `<rect x="${(cx - pitch / 2 + 0.5).toFixed(2)}" y="${(cy - size * 0.4).toFixed(2)}" width="${(pitch - 1).toFixed(2)}" height="${(size * 0.8).toFixed(2)}" rx="${(size * 0.4).toFixed(2)}" fill="${hiddenBlocked ? "var(--color-danger-soft)" : "#e9eae6"}"/>`;
    out += `<text x="${cx.toFixed(2)}" y="${(cy + 3.2).toFixed(2)}" text-anchor="middle" font-size="${chip.length > 2 ? 8.5 : 9.5}" font-weight="700" fill="${hiddenBlocked ? C.block : C.ink2}">${chip}</text>`;
  }
  return out;
}

function toolsTip(i) {
  const tools = M.R[i].tools;
  const lines = tools.map((t) => {
    const inner = t.subagent ? runTools(t.subagent).map((u) => `\n   └ ${toolTitle(u)}${u.summary ? ` · ${u.summary}` : ""}`).join("") : "";
    return `${toolTitle(t)}${t.summary ? ` · ${t.summary}` : ""}${stopped(t) ? ` (${stopTag(t)})` : ""}${inner}`;
  });
  return `요청 ${M.R[i].index}\n${lines.length > 0 ? lines.join("\n") : "도구 없음"}`;
}

function buildPlot() {
  const svg = document.getElementById("plot");
  const gutSvg = document.getElementById("gut");
  const sc = scroller();
  const { n, ctx, cr, cw, cause, R, compacts, turnAt, miss, hookLanes, events, runs } = M;
  const avail = Math.max(640, sc.clientWidth - GUTTER);
  const w = clamp(avail / n, MIN_CELL, MAX_CELL);
  const plotW = n * w;
  const scrolls = plotW > avail + 1;
  const gap = w > 40 ? 10 : 3;
  const cx = (i) => (i + 0.5) * w;
  const cellX = (i) => i * w + gap / 2;
  const cellW = Math.max(1.5, w - gap);
  const compact = hookLanes.length > 4;
  const gr = clamp(w - 3, 10, 16) / 2;
  const gsz = gr * 2;

  // 이벤트 글자는 안 겹치는 줄을 찾아 놓고, 그래도 안 되면 번호만, 그것도 안 되면 기호만 남긴다.
  const evRows = M.evRows;
  const rowEnd = Array.from({ length: evRows }, () => -10);
  const placed = [];
  for (const e of events.filter((q) => q.kind !== "turn")) {
    const px = cx(e.i);
    for (const text of [e.label, String(e.i + 1), ""]) {
      const tw = text === "" ? 0 : textWidth(text) + 5;
      const right = px + gr + tw <= plotW;
      const left = right ? px - gr : px - gr - tw;
      const end = right ? px + gr + tw : px + gr;
      const row = rowEnd.findIndex((re) => left >= re + 5);
      if (row >= 0) {
        rowEnd[row] = end;
        placed.push({ e, row, text, right, px, tw, left });
        break;
      }
    }
  }
  for (const item of placed) {
    const next = placed.filter((q) => q.row === item.row && q.left > item.left).sort((a, b) => a.left - b.left)[0];
    item.limit = next === undefined ? Number.POSITIVE_INFINITY : next.left - 6;
  }

  let y = 0;
  const QY = y;
  y += 20;
  const EY = y;
  y += 20 * evRows;
  let MY = null;
  if (runs.length > 1) {
    y += 3;
    MY = y;
    y += 16;
  }
  y += 12;
  const ymin = Math.max(0, Math.floor((Math.min(...ctx) * 0.85) / 5000) * 5000);
  const ymax = M.peak * 1.07;
  const chTop = y + 4;
  const chH = n <= 40 ? 120 : 64;
  const chBase = chTop + chH;
  y = chBase + 8;
  const Y = (v) => chBase - ((Math.max(v, ymin) - ymin) / (ymax - ymin)) * chH;
  let thTop = null;
  const thH = 26;
  if (M.hasThinking) {
    thTop = y;
    y += thH + 6;
  }
  const tlTop = y;
  const tlH = 24;
  y += tlH + 8;
  const rows = instructionRows();
  const rowH = 23;
  const inTop = y;
  y += rows.length * rowH + 8;
  const hkTop = y;
  const hkH = compact ? 22 : 31;
  y += hookLanes.length * hkH + 4;
  const axisY = y;
  const H = axisY + 28;
  const gk = clamp((w - 2) / 16, 0.8, compact ? 1.05 : 1.3);
  G = { plotW, avail, w, H, axisY, qTop: QY, eTop: EY, tlTop, tlH, hooksPos: [], gk, gr, scrolls, hitTop: EY + 20 * evRows };
  svg.setAttribute("width", plotW);
  svg.setAttribute("height", H);
  svg.setAttribute("viewBox", `0 0 ${plotW} ${H}`);
  gutSvg.setAttribute("width", GUTTER);
  gutSvg.setAttribute("height", H);
  gutSvg.setAttribute("viewBox", `0 0 ${GUTTER} ${H}`);

  let o = `<defs>
    <pattern id="hatch-start" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#e6e8e9"/><rect width="2.5" height="6" fill="#bfc4c7"/></pattern>
    <pattern id="hatch-miss" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#fff"/><rect width="2.5" height="6" fill="${C.ink}"/></pattern>
  </defs>`;
  let g = "";
  const label = (yy, text, sub) => `<text x="0" y="${yy}" font-size="12" font-weight="700" fill="${C.ink}">${text}</text>${sub ? `<text x="0" y="${yy + 12}" font-size="10.5" fill="${C.ink3}">${sub}</text>` : ""}`;

  // 캐시 미스 띠와 안내선: 모두 그 요청 칸의 가운데에 놓는다.
  miss.forEach((m, i) => {
    if (m) o += `<rect x="${i * w}" y="${chTop - 4}" width="${w}" height="${(thTop === null ? chBase + 8 : thTop + thH) - chTop + 4}" fill="url(#hatch-start)" opacity=".55"/>`;
  });
  for (const e of events) {
    const look = e.kind === "turn" ? `stroke="#bdbdb5" stroke-dasharray="2 4"` : e.kind === "compact" ? `stroke="${C.talk}" stroke-width="1.3"` : `stroke="${C.ink}" stroke-opacity=".4" stroke-dasharray="1 3"`;
    o += `<line x1="${cx(e.i)}" x2="${cx(e.i)}" y1="${QY + 20}" y2="${axisY}" ${look}/>`;
  }

  // 질문 줄: 질문 번호 · 요청 번호, 턴 비용(추정), 질문 글
  g += `<text x="0" y="${QY + 14}" font-size="11" font-weight="600" fill="${C.ink3}">질문 · 턴 비용<tspan font-weight="500"> 추정</tspan></text>`;
  const questions = events.filter((e) => e.kind === "turn");
  questions.forEach((e, k) => {
    const px = cx(e.i);
    const cy = QY + 10;
    const cost = M.turnCost[e.i];
    o += `<rect x="${px - gr}" y="${cy - gr}" width="${gsz}" height="${gsz}" rx="4" fill="${C.ink}"/><text x="${px}" y="${cy + 4}" text-anchor="middle" font-size="${gsz > 12 ? 11 : 9}" font-weight="700" fill="#fff">?</text>`;
    const x0 = px + gr + 5;
    const limit = k + 1 < questions.length ? cx(questions[k + 1].i) - gr - 8 : Math.min(plotW, x0 + 560);
    const head = `질문 ${turnAt[e.i]} · ${e.i + 1}`;
    const costText = cost === null ? "" : `  ${usd(cost)}`;
    const room = limit - x0 - textWidth(`${head + costText}  `);
    if (room < 24) o += `<text class="qlab" data-qi="${e.i}" x="${x0}" y="${QY + 14}" font-size="11.5" font-weight="600" fill="${C.ink}">${esc(head)}</text>`;
    else {
      let cut = "";
      for (const ch of R[e.i].prompt) {
        if (textWidth(`${cut}${ch}…`) > room) {
          cut += "…";
          break;
        }
        cut += ch;
      }
      o += `<text class="qlab" data-qi="${e.i}" x="${x0}" y="${QY + 14}" font-size="11.5" font-weight="600" fill="${C.ink}" stroke="#fff" stroke-width="3" paint-order="stroke">${esc(head)}<tspan fill="${C.ink2}">${esc(costText)}</tspan><tspan font-weight="500" fill="${C.ink2}">  ${esc(cut)}</tspan></text>`;
    }
    o += `<rect data-sel="${e.i}" x="${px - gr}" y="${QY}" width="${Math.max(20, limit - px + gr)}" height="20" fill="transparent" style="cursor:pointer"><title>${esc(questionTitle(e.i))}</title></rect>`;
  });

  // 이벤트 줄
  g += `<text x="0" y="${EY + 14}" font-size="11" font-weight="600" fill="${C.ink3}">이벤트</text>`;
  for (const { e, row, text, right, px, tw, limit } of placed) {
    const cy = EY + row * 20 + 10;
    let glyph;
    if (e.kind === "compact") glyph = `<circle cx="${px}" cy="${cy}" r="${gr}" fill="#fff" stroke="${C.ink2}" stroke-width="1.5"/><path d="M${px} ${cy - gr * 0.5}L${px} ${cy + gr * 0.45}M${px - gr * 0.4} ${cy + gr * 0.05}L${px} ${cy + gr * 0.5} ${px + gr * 0.4} ${cy + gr * 0.05}" fill="none" stroke="${C.ink2}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`;
    else if (e.kind === "deny") glyph = `<circle cx="${px}" cy="${cy}" r="${gr}" fill="${C.block}"/><path d="M${px - gr * 0.42} ${cy - gr * 0.42}L${px + gr * 0.42} ${cy + gr * 0.42}M${px + gr * 0.42} ${cy - gr * 0.42}L${px - gr * 0.42} ${cy + gr * 0.42}" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/>`;
    else if (e.kind === "miss") glyph = `<rect x="${px - gr}" y="${cy - gr}" width="${gsz}" height="${gsz}" rx="4" fill="#fff" stroke="${C.ink}" stroke-width="1.6"/><path d="M${px - gr * 0.45} ${cy - gr * 0.3}L${px + gr * 0.45} ${cy - gr * 0.3} ${px} ${cy + gr * 0.5}z" fill="${C.ink}"/>`;
    else glyph = `<rect x="${px - gr}" y="${cy - gr}" width="${gsz}" height="${gsz}" rx="4" fill="${C.ink}"/><text x="${px}" y="${cy + 3.8}" text-anchor="middle" font-size="${gsz > 12 ? 10.5 : 8.5}" font-weight="700" fill="#fff">M</text>`;
    o += glyph;
    if (text !== "") o += `<text class="elab" data-x0="${right ? px + gr + 5 : px - gr - 5}" data-tw="${tw - 5}" data-limit="${limit}" data-right="${right}" x="${right ? px + gr + 5 : px - gr - 5}" y="${cy + 4}" text-anchor="${right ? "start" : "end"}" font-size="11.5" font-weight="600" fill="${C.ink}" stroke="#fff" stroke-width="3" paint-order="stroke">${esc(text)}</text>`;
    o += `<rect x="${px - gr}" y="${cy - 10}" width="${gsz}" height="20" fill="transparent"><title>${esc(e.label)}</title></rect>`;
  }
  if (MY !== null) {
    g += `<text x="0" y="${MY + 12}" font-size="11" font-weight="600" fill="${C.ink3}">모델 · effort</text>`;
    runs.forEach((run, k) => {
      const xa = run.from * w;
      const xb = (run.to + 1) * w;
      const dark = k > 0 && run.model !== null;
      const text = run.model === null ? "모델 기록 없음" : `${run.model.replace(/^claude-/, "")}${run.effort === null ? "" : ` · ${run.effort}`}`;
      o += `<rect x="${xa + 1}" y="${MY}" width="${xb - xa - 2}" height="16" rx="3" fill="${dark ? C.ink : "#e9eae6"}"><title>${esc(run.model ?? "모델 기록 없음")}${run.effort === null ? "" : ` · effort ${esc(run.effort)}`}</title></rect>`;
      o += `<text class="mlab" data-xa="${xa}" data-xb="${xb}" data-tw="${textWidth(text)}" x="${xa + 7}" y="${MY + 12}" font-size="11" font-weight="600" fill="${dark ? "#fff" : C.ink2}" pointer-events="none">${esc(text)}</text>`;
    });
  }

  // 컨텍스트 막대: 아래는 캐시에서 읽은 것, 위 조각은 새로 쓴 것(원인 색). 축은 가까이 당겨 그리고 끊김 표시를 둔다.
  const step = [2500, 5000, 10000, 20000, 25000, 50000].find((c) => (ymax - ymin) / c <= 5) ?? 50000;
  for (let v = Math.ceil((ymin + 1) / step) * step; v < ymax; v += step) {
    o += `<line x1="0" x2="${plotW}" y1="${Y(v)}" y2="${Y(v)}" stroke="${C.hair}"/>`;
    if (chBase - Y(v) > 16) g += `<text x="${GUTTER - 12}" y="${Y(v) + 4}" text-anchor="end" font-size="11" fill="${C.ink3}">${v / 1000}k</text>`;
  }
  g += `<text x="0" y="${chTop + 10}" font-size="12" font-weight="700" fill="${C.ink}">컨텍스트</text><text x="0" y="${chTop + 23}" font-size="10.5" fill="${C.ink3}">아래 막대 = 캐시에서 읽음</text><text x="0" y="${chTop + 35}" font-size="10.5" fill="${C.ink3}">윗조각 = 새로 쓴 것</text>`;
  const deltas = ctx.map((v, i) => (i === 0 ? 0 : v - ctx[i - 1]));
  const labelled = new Set();
  if (w >= 44) deltas.forEach((d, i) => { if (i > 0 && d > 0) labelled.add(i); });
  else {
    const max = Math.max(5, Math.round(n / 6));
    deltas.map((d, i) => [d, i]).filter((a) => a[0] > 0).sort((a, b) => b[0] - a[0]).forEach(([, i]) => {
      if (labelled.size < max && ![...labelled].some((j) => Math.abs(j - i) < 3)) labelled.add(i);
    });
  }
  for (let i = 0; i < n; i += 1) {
    const x = cellX(i);
    const c = cause[i];
    const total = ctx[i];
    let acc = 0;
    const seg = (v, fill) => {
      if (v <= 0) return;
      const top = Y(acc + v);
      const bottom = Y(acc);
      o += `<rect x="${x}" y="${top}" width="${cellW}" height="${Math.max(2, bottom - top)}" fill="${fill}"/>`;
      acc += v;
    };
    seg(cr[i], C.pale);
    if (i === 0) seg(cw[i] + M.inp[i], "url(#hatch-start)");
    else if (miss[i]) {
      const added = Math.min(Math.max(0, ctx[i] - ctx[i - 1]), cw[i]);
      seg(cw[i] - added, "url(#hatch-miss)");
      seg(added + M.inp[i], causeColor(c));
    } else seg(cw[i] + M.inp[i], c.kind === "compact" ? C.talk : causeColor(c));
    if (miss[i]) o += `<rect x="${x - 0.5}" y="${Y(total)}" width="${cellW + 1}" height="${chBase - Y(total)}" fill="none" stroke="${C.ink}" stroke-width="1.2" stroke-dasharray="3 2"/>`;
    if (injectAt(M, i)) o += `<rect x="${x}" y="${Y(total) - 4.5}" width="${cellW}" height="3" rx="1" fill="${C.hook}"/>`;
    if (c.kind === "compact") {
      const top = Y(ctx[i - 1]);
      o += `<rect x="${x + 0.5}" y="${top}" width="${cellW - 1}" height="${Y(ctx[i]) - top}" fill="none" stroke="${C.talk}" stroke-dasharray="3 3"/>`;
      o += `<text class="elab" data-right="true" data-x0="${x + cellW + 5}" data-tw="${textWidth(`-${fmt(c.amount)}`)}" data-limit="Infinity" x="${x + cellW + 5}" y="${top + 12}" font-size="11.5" font-weight="700" fill="${C.ink2}" stroke="#fff" stroke-width="3" paint-order="stroke">-${fmt(c.amount)}</text>`;
    }
    if (labelled.has(i)) o += `<text x="${x + cellW / 2}" y="${Y(total) - (injectAt(M, i) ? 8 : 4.5)}" text-anchor="middle" font-size="11" font-weight="700" fill="${causeColor(c)}" stroke="#fff" stroke-width="3" paint-order="stroke">+${fmt(deltas[i])}</text>`;
  }
  let zigzag = `M0 ${chBase - 7}`;
  for (let xx = 0; xx < plotW; xx += 8) zigzag += " l4 -3 l4 3";
  o += `<rect x="0" y="${chBase - 9}" width="${plotW}" height="6" fill="#fff"/><path d="${zigzag}" fill="none" stroke="${C.ink3}" stroke-width="1"/><line x1="0" x2="${plotW}" y1="${chBase}" y2="${chBase}" stroke="${C.line}"/>`;
  g += `<text x="${GUTTER - 12}" y="${chBase + 3}" text-anchor="end" font-size="11" fill="${C.ink3}">${ymin / 1000}k부터</text>`;

  // Thinking: 출력 토큰 가운데 생각에 쓴 몫. 기록이 없는 세션에서는 줄 자체를 뺀다.
  if (thTop !== null) {
    const max = Math.max(1, ...R.map((r) => r.thinkingTokens ?? 0));
    const base = thTop + thH;
    g += `${label(thTop + 13, "Thinking")}<text x="0" y="${thTop + 25}" font-size="10.5" fill="${C.ink3}">출력 토큰 · 최대 ${num(max)}</text>`;
    o += `<line x1="0" x2="${plotW}" y1="${base}" y2="${base}" stroke="${C.line}"/>`;
    R.forEach((r, i) => {
      const t = r.thinkingTokens ?? 0;
      if (t <= 0) return;
      const h = Math.max(2, (t / max) * (thH - 3));
      o += `<rect x="${cellX(i)}" y="${base - h}" width="${cellW}" height="${h}" rx="1" fill="${C.think}"/>`;
    });
  }

  // 도구
  g += label(tlTop + 16, "부른 도구");
  R.forEach((r, i) => {
    if (r.tools.length > 0) o += toolCell(r.tools, w, cx(i), tlTop + tlH / 2);
    // 도구 없이 글만 쓴 요청은 답을 마친 곳이다. 눌러 보면 아래에 응답 전문이 나온다.
    else if (r.reply) o += `<text x="${cx(i)}" y="${tlTop + tlH / 2 + 4}" text-anchor="middle" font-size="11" font-weight="700" fill="${C.ink2}">답</text>`;
  });

  // 지침: 실린 파일만 한 줄씩. 처음 실린 칸에 ◆, 그 뒤 압축 전까지 띠로 남는다.
  o += `<line x1="0" x2="${plotW}" y1="${inTop - 4}" y2="${inTop - 4}" stroke="${C.line}"/>`;
  g += `<line x1="0" x2="${GUTTER}" y1="${inTop - 4}" y2="${inTop - 4}" stroke="${C.line}"/>`;
  rows.forEach((row, k) => {
    const top = inTop + k * rowH;
    const cy = top + rowH / 2;
    if (row.type === "note") {
      g += `<text x="0" y="${cy + 4}" font-size="12" font-weight="600" fill="${C.ink3}">지침</text>`;
      o += `<text class="mlab" data-xa="0" data-xb="${plotW}" data-tw="${textWidth(M.instrNote)}" x="7" y="${cy + 4}" font-size="11.5" fill="${C.ink3}">${esc(M.instrNote)}</text>`;
      return;
    }
    if (k > 0) o += `<line x1="0" x2="${plotW}" y1="${top}" y2="${top}" stroke="${C.hair}"/>`;
    const indent = row.type === "member" || row.type === "unread" ? 14 : 0;
    if (row.type === "group" || row.type === "unloaded") {
      const open = expanded.has(row.key);
      const isGroup = row.type === "group";
      g += `<text x="0" y="${cy + 4}" font-size="12" font-weight="600" fill="${isGroup ? C.doc : C.ink3}">${open ? "▾" : "▸"} ${esc(row.label)}<tspan font-weight="500" fill="${C.ink3}">${isGroup ? ` ${row.files.length}` : ""}</tspan></text>`;
      g += `<rect data-toggle="${row.key}" x="0" y="${top}" width="${GUTTER - 6}" height="${rowH}" fill="transparent"/>`;
    } else {
      const unread = row.type === "unread";
      const first = row.file.loads[0];
      const reason = unread ? "" : `${REASONS_SHORT[first.reason] ?? first.reason}${row.file.loads.length > 1 ? ` · ${row.file.loads.length}번` : ""}`;
      const room = GUTTER - 12 - indent - (reason ? textWidth(reason) * 0.92 + 10 : 0);
      g += `<text x="${indent}" y="${cy + 4}" font-size="11.5" font-weight="600" fill="${unread ? C.ink3 : C.ink}"><title>${esc(row.file.path)}</title>${esc(fitPath(row.file.path, room))}</text>`;
      if (reason) g += `<text x="${GUTTER - 12}" y="${cy + 4}" text-anchor="end" font-size="10.5" fill="${C.doc}">${esc(reason)}</text>`;
    }
    if (row.type === "unloaded" || row.type === "unread") {
      o += `<line x1="0" x2="${plotW}" y1="${cy}" y2="${cy}" stroke="${C.line}" stroke-dasharray="3 5"/>`;
      return;
    }
    const spans = [];
    const marks = new Map();
    for (const file of row.files) for (const load of file.loads) {
      if (load.at >= n) continue;
      const cut = compacts.find((c) => c > load.at);
      spans.push([load.at, cut ?? n, cut !== undefined]);
      marks.set(load.at, (marks.get(load.at) ?? 0) + 1);
    }
    for (const [from, to, cut] of spans) {
      o += `<rect x="${from * w}" y="${cy - 6}" width="${Math.max(2, (to - from) * w)}" height="12" rx="3" fill="${C.doc}" opacity="${row.type === "group" ? 0.09 : 0.13}"/>`;
      if (cut) o += `<line x1="${to * w}" x2="${to * w}" y1="${cy - 6}" y2="${cy + 6}" stroke="${C.doc}" stroke-width="1.5" opacity=".5"/>`;
    }
    for (const [at, count] of marks) {
      const px = cx(at);
      o += `<path d="M${px} ${cy - 6.5}L${px + 6.5} ${cy} ${px} ${cy + 6.5} ${px - 6.5} ${cy}z" fill="${C.doc}" stroke="#fff" stroke-width="1.5"/>`;
      if (count > 1) o += `<text x="${px}" y="${cy + 3.4}" text-anchor="middle" font-size="9" font-weight="700" fill="#fff">${count}</text>`;
    }
  });

  // Hook: 종류마다 한 줄. 줄 이름에 원래 이벤트 이름을 함께 쓴다.
  o += `<line x1="0" x2="${plotW}" y1="${hkTop - 4}" y2="${hkTop - 4}" stroke="${C.line}"/>`;
  g += `<line x1="0" x2="${GUTTER}" y1="${hkTop - 4}" y2="${hkTop - 4}" stroke="${C.line}"/>`;
  hookLanes.forEach((lane, k) => {
    const cy = hkTop + k * hkH + hkH / 2;
    const counts = lane.counts.map((c) => `<tspan${c.bad ? ` fill="${C.block}" font-weight="700"` : ""}>${esc(c.t)}</tspan>`).join('<tspan fill="#b9bbbf"> · </tspan>');
    g += hookGlyph(lane.role, sampleHook, 9, cy, compact ? 0.95 : 1.1);
    if (compact) {
      g += `<text x="24" y="${cy + 4}" font-size="10.5" font-weight="700" fill="${C.hook}">${esc(lane.key)}<tspan font-weight="500" fill="${C.ink2}"> · ${esc(lane.label)}</tspan></text><text x="${GUTTER - 8}" y="${cy + 4}" text-anchor="end" font-size="10.5" fill="${C.ink3}">${counts}</text>`;
    } else {
      g += `<text x="24" y="${cy - 1}" font-size="11.5" font-weight="700" fill="${C.hook}">${esc(lane.key)}<tspan font-weight="500" fill="${C.ink2}"> · ${esc(lane.label)}</tspan></text><text x="24" y="${cy + 11}" font-size="10.5" fill="${C.ink3}">${counts}</text>`;
    }
    o += `<line x1="0" x2="${plotW}" y1="${cy}" y2="${cy}" stroke="${C.hair}"/>`;
  });
  R.forEach((r, i) => {
    for (const h of r.hooks) {
      const k = hookLanes.findIndex((lane) => lane.key === M.laneOf(h));
      if (k < 0) continue;
      const cy = hkTop + k * hkH + hkH / 2;
      o += hookGlyph(hookRole(h.event), h, cx(i), cy, gk);
      (G.hooksPos[i] ??= []).push({ x: cx(i), y: cy });
    }
  });

  // 가로축: 요청 번호
  o += `<line x1="0" x2="${plotW}" y1="${axisY}" y2="${axisY}" stroke="${C.line}"/>`;
  g += `<text x="0" y="${axisY + 17}" font-size="11" fill="${C.ink3}">요청</text>`;
  const every = n <= 15 ? 1 : 5;
  R.forEach((r, i) => {
    if (r.index === 1 || r.index % every === 0) o += `<line x1="${cx(i)}" x2="${cx(i)}" y1="${axisY}" y2="${axisY + 4}" stroke="${C.ink3}"/><text data-tick="${i}" x="${cx(i)}" y="${axisY + 17}" text-anchor="middle" font-size="11" fill="${C.ink3}">${r.index}</text>`;
  });
  o += '<g id="qchip"></g>';
  o += `<rect id="veil" y="${QY}" height="${axisY - QY}" fill="#fff" opacity="0"/>`;
  o += `<rect id="selband" y="${QY}" height="${axisY - QY}" fill="${C.ink}" opacity=".06"/><rect id="selcap" y="${QY}" height="2" fill="${C.ink}"/><g id="selring"></g><g id="selnum"></g>`;
  o += `<rect id="hit" x="0" y="${G.hitTop}" width="${plotW}" height="${axisY - G.hitTop}" fill="transparent" style="cursor:crosshair"/>`;
  svg.innerHTML = o;
  gutSvg.innerHTML = g;

  const hit = svg.querySelector("#hit");
  const indexAt = (event) => clamp(Math.floor((event.clientX - svg.getBoundingClientRect().left) / G.w), 0, n - 1);
  hit.addEventListener("mousemove", (event) => {
    const i = indexAt(event);
    if (i !== hover) {
      hover = i;
      paint();
    }
    const yy = event.clientY - svg.getBoundingClientRect().top;
    if (yy >= G.tlTop - 2 && yy <= G.tlTop + G.tlH + 2 && M.R[i].tools.length > 0) {
      tip.textContent = toolsTip(i);
      tip.style.display = "block";
      tip.style.left = `${Math.min(window.innerWidth - 380, event.clientX + 12)}px`;
      tip.style.top = `${event.clientY + 14}px`;
    } else tip.style.display = "none";
  });
  hit.addEventListener("mouseleave", () => {
    hover = null;
    tip.style.display = "none";
    paint();
  });
  hit.addEventListener("click", (event) => choose(indexAt(event)));
  svg.addEventListener("click", (event) => {
    const target = event.target instanceof window.Element ? event.target.closest("[data-sel]") : null;
    if (target !== null) choose(Number(target.dataset.sel));
  });
  updateSticky();
}

const questionTitle = (i) => {
  const cost = M.turnCost[i];
  return `질문 ${M.turnAt[i]} · ${i + 1}${cost === null ? "" : `  ${usd(cost)} (추정)`}\n${M.R[i].prompt}`;
};

/** 스크롤해도 모델 줄 글자 · 질문 칩 · 잘리는 이벤트 글자가 보이는 구간 안에 남게 한다. */
function updateSticky() {
  if (G === null) return;
  const left = scroller().scrollLeft;
  for (const el of document.querySelectorAll("#plot .mlab")) {
    const xa = Number(el.dataset.xa);
    const xb = Number(el.dataset.xb);
    const tw = Number(el.dataset.tw);
    const x = Math.max(xa + 7, left + 7);
    if (x + tw > xb - 4) el.style.visibility = "hidden";
    else {
      el.setAttribute("x", String(x));
      el.style.visibility = "visible";
    }
  }
  // 왼쪽 가장자리에 걸려 잘리는 이벤트 글자는 보이는 구간 안으로 옮긴다(다음 글자와 겹치지 않을 때만).
  for (const el of document.querySelectorAll("#plot .elab")) {
    if (el.dataset.right !== "true") continue;
    const x0 = Number(el.dataset.x0);
    const tw = Number(el.dataset.tw);
    const limit = Number(el.dataset.limit);
    const cutOff = x0 < left + 4 && x0 + tw > left;
    el.setAttribute("x", String(cutOff ? Math.max(x0, Math.min(left + 6, limit - tw)) : x0));
  }
  // 지나온 질문의 번호 · 글 · 턴 비용
  const chip = document.getElementById("qchip");
  const questions = M.events.filter((e) => e.kind === "turn");
  const cx = (i) => (i + 0.5) * G.w;
  const leftIndex = Math.floor(left / G.w);
  const current = questions.findLast((e) => e.i <= leftIndex);
  for (const el of document.querySelectorAll("#plot .qlab")) el.style.visibility = "visible";
  if (current === undefined || cx(current.i) - G.gr >= left - 2) {
    chip.innerHTML = "";
    return;
  }
  for (const el of document.querySelectorAll(`#plot .qlab[data-qi="${current.i}"]`)) el.style.visibility = "hidden";
  const next = questions.find((e) => e.i > current.i);
  const x0 = left + 6;
  const limit = Math.min(next === undefined ? left + G.avail - 10 : cx(next.i) - G.gr - 8, x0 + 600);
  const cost = M.turnCost[current.i];
  const head = `질문 ${M.turnAt[current.i]} · ${current.i + 1}`;
  const costText = cost === null ? "" : `  ${usd(cost)}`;
  const room = limit - x0 - 24 - textWidth(`${head + costText}  `);
  const prompt = M.R[current.i].prompt;
  let cut = "";
  if (room >= 24) {
    for (const ch of prompt) {
      if (textWidth(`${cut}${ch}…`) > room) {
        cut += "…";
        break;
      }
      cut += ch;
    }
  }
  const body = room >= 24 ? `${esc(head)}<tspan fill="${C.ink2}">${esc(costText)}</tspan><tspan font-weight="500" fill="${C.ink2}">  ${esc(cut)}</tspan>` : esc(head);
  const width = 24 + (room >= 24 ? textWidth(`${head + costText}  ${cut}`) : textWidth(head)) + 10;
  chip.innerHTML = `<g data-sel="${current.i}" style="cursor:pointer"><rect x="${x0 - 3}" y="${G.qTop + 1}" width="${width}" height="18" rx="9" fill="#fff" stroke="${C.line}"/><rect x="${x0 + 2}" y="${G.qTop + 3}" width="14" height="14" rx="4" fill="${C.ink}"/><text x="${x0 + 9}" y="${G.qTop + 14.2}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#fff">?</text><text x="${x0 + 22}" y="${G.qTop + 14}" font-size="11.5" font-weight="600" fill="${C.ink}">${body}</text><title>${esc(questionTitle(current.i))}</title></g>`;
}

// ── 개요 미니맵: 스크롤 위치와 맞물린다 ───────────────

function scrollToIndex(i, fraction, smooth) {
  scroller().scrollTo({ left: clamp(i * G.w - G.avail * fraction, 0, Math.max(0, G.plotW - G.avail)), behavior: smooth ? "smooth" : "auto" });
}

function buildOverview() {
  const svg = document.getElementById("ov");
  if (!G.scrolls) {
    svg.style.display = "none";
    OV = null;
    return;
  }
  svg.style.display = "block";
  const W = Math.max(900, svg.parentElement.clientWidth - 32);
  const X0 = GUTTER;
  const X1 = W - 8;
  const PW = X1 - X0;
  const H = 44;
  const T = 12;
  const B = H - 5;
  const { n, ctx, R, events, turnAt } = M;
  const cell = PW / n;
  const px = (i) => X0 + (i + 0.5) * cell;
  const Y = (v) => B - (v / M.peak) * (B - T);
  OV = { X0, PW, cell, px };
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("height", H);
  let o = `<text x="0" y="${T + 6}" font-size="12" font-weight="700" fill="${C.ink}">전체 ${n}요청</text><text x="0" y="${T + 19}" font-size="10.5" fill="${C.ink3}">눌러서 이동</text>`;
  let d = `M${X0} ${B}`;
  ctx.forEach((v, i) => { d += ` L${X0 + i * cell} ${Y(v)} L${X0 + (i + 1) * cell} ${Y(v)}`; });
  o += `<path d="${d} L${X1} ${B}z" fill="${C.pale}"/><line x1="${X0}" x2="${X1}" y1="${B}" y2="${B}" stroke="${C.line}"/>`;
  for (const e of events) {
    const x = px(e.i);
    if (e.kind === "turn") {
      o += `<line x1="${x}" x2="${x}" y1="${T - 2}" y2="${B}" stroke="${C.ink}" stroke-width="1.2"/><text x="${x + 3}" y="${T + 4}" font-size="10" font-weight="700" fill="${C.ink}">${turnAt[e.i]}</text>`;
      o += `<rect data-jump="${e.i}" x="${x - 4}" y="0" width="8" height="${H}" fill="transparent" style="cursor:pointer"><title>${esc(`${e.label}  ${R[e.i].prompt}`)}</title></rect>`;
    } else if (e.kind === "compact") o += `<line x1="${x}" x2="${x}" y1="${T + 6}" y2="${B}" stroke="${C.talk}" stroke-width="1.4"/><circle cx="${x}" cy="${B - 4}" r="3" fill="#fff" stroke="${C.ink2}"/>`;
    else if (e.kind === "miss") o += `<path d="M${x - 3.5} ${B - 9}L${x + 3.5} ${B - 9} ${x} ${B - 3}z" fill="${C.ink}"/>`;
    else if (e.kind === "deny") o += `<circle cx="${x}" cy="${B - 6}" r="3.2" fill="${C.block}"/>`;
    else o += `<rect x="${x - 3}" y="${B - 9}" width="6" height="6" fill="${C.ink}"/>`;
  }
  o += `<rect id="ovbrush" y="${T - 3}" height="${B - T + 5}" rx="3" fill="${C.ink}" fill-opacity=".08" stroke="${C.ink}" stroke-width="1.5" pointer-events="none"/>`;
  o += `<line id="ovsel" y1="${T - 3}" y2="${B + 2}" stroke="${C.ink}" stroke-width="0" pointer-events="none"/>`;
  svg.innerHTML = o;
  svg.onclick = (event) => {
    const target = event.target instanceof window.Element ? event.target.closest("[data-jump]") : null;
    if (target !== null) {
      choose(Number(target.dataset.jump));
      scrollToIndex(Number(target.dataset.jump), 0.1, true);
      return;
    }
    const rect = svg.getBoundingClientRect();
    const at = ((event.clientX - rect.left) * (W / rect.width) - X0) / cell;
    scrollToIndex(clamp(at, 0, n - 1), 0.5, true);
  };
}

function syncOverview() {
  const brush = document.getElementById("ovbrush");
  if (OV === null || brush === null) return;
  brush.setAttribute("x", String(OV.X0 + (scroller().scrollLeft / G.plotW) * OV.PW));
  brush.setAttribute("width", String(Math.min(OV.PW, (G.avail / G.plotW) * OV.PW)));
}

// ── 고르기 · 그리기 ──────────────────────────────────

function stopPlay() {
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
  playButton.textContent = replay && M !== null && pinned < M.n - 1 ? "▶ 이어서" : "▶ 재생";
}

/** 칸을 눌러 고른다. 사람이 고른 뒤에는 새 요청이 와도 따라가지 않는다. */
function choose(i) {
  stopPlay();
  replay = false;
  pinned = i;
  state.selectedRequest = M.R[i].index;
  state.followRequest = false;
  paint();
}

/** 고른 칸이 보이는 구간 밖이면 스크롤해 가져온다. follow면 재생처럼 조금씩 따라간다. */
function reveal(i, follow) {
  if (G === null || !G.scrolls) return;
  const sc = scroller();
  const x = i * G.w;
  const left = sc.scrollLeft;
  if (follow) {
    if (x > left + G.avail * 0.7 || x < left) sc.scrollLeft = clamp(x - G.avail * 0.6, 0, G.plotW - G.avail);
  } else if (x < left + 24 || x + G.w > left + G.avail - 24) sc.scrollLeft = clamp(x - G.avail / 2, 0, G.plotW - G.avail);
}

function step(delta) {
  stopPlay();
  replay = false;
  pinned = clamp(pinned + delta, 0, M.n - 1);
  state.selectedRequest = M.R[pinned].index;
  state.followRequest = false;
  hover = null;
  reveal(pinned, false);
  paint();
}

function play() {
  if (timer !== null) {
    stopPlay();
    return;
  }
  if (!replay || pinned >= M.n - 1) pinned = -1;
  replay = true;
  hover = null;
  state.followRequest = false;
  playButton.textContent = "Ⅱ 정지";
  const tick = () => {
    if (pinned >= M.n - 1) {
      stopPlay();
      playButton.textContent = "▶ 다시";
      return;
    }
    pinned += 1;
    state.selectedRequest = M.R[pinned].index;
    reveal(pinned, true);
    paint();
  };
  tick();
  timer = setInterval(tick, M.n > 100 ? 120 : M.n > 20 ? 380 : 1100);
}

function paint() {
  const i = hover ?? pinned;
  const x = i * G.w;
  const tx = x + G.w / 2;
  const set = (id, attrs) => {
    const el = document.getElementById(id);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  };
  set("selband", { x, width: G.w });
  set("selcap", { x, width: G.w });
  document.getElementById("selnum").innerHTML = `<rect x="${tx - 13}" y="${G.axisY + 3}" width="26" height="19" rx="9.5" fill="${C.ink}"/><text x="${tx}" y="${G.axisY + 17}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#fff">${M.R[i].index}</text>`;
  document.getElementById("selring").innerHTML = (G.hooksPos[i] ?? []).map((p) => `<circle cx="${p.x}" cy="${p.y}" r="${9 * G.gk + 3}" fill="none" stroke="${C.ink}" stroke-width="1.5"/>`).join("");
  for (const t of document.querySelectorAll("#plot text[data-tick]")) t.style.visibility = Math.abs(Number(t.getAttribute("x")) - tx) < 22 ? "hidden" : "visible";
  const veilX = (pinned + 1) * G.w;
  set("veil", { x: veilX, width: Math.max(0, G.plotW - veilX), opacity: replay ? 0.78 : 0 });
  if (OV !== null) set("ovsel", { x1: OV.px(i), x2: OV.px(i), "stroke-width": 2 });
  syncOverview();
  detail(i);
  showModel(i);
}

function row(mark, head, sub, wrap, title) {
  return `<div class="row"><div class="m">${mark}</div><div class="tx"><div class="tt"${title ? ` title="${esc(title)}"` : ""}>${head}</div>${sub ? `<div class="ss${wrap ? " w" : ""}">${sub}</div>` : ""}</div></div>`;
}
/** 셸 명령 줄: 명령을 고정폭 글자로 세 줄까지 접어 보인다. 전체는 마우스를 올리면 보인다. */
function codeRow(mark, head, command) {
  return `<div class="row"><div class="m">${mark}</div><div class="tx"><div class="tt wrap">${head}</div><code class="cmd" title="${esc(command)}">${esc(command)}</code></div></div>`;
}
const diamond = (color) => `<svg width="14" height="14" viewBox="-7 -7 14 14"><path d="M0-6.5L6.5 0 0 6.5-6.5 0z" fill="${color}"/></svg>`;
/** 걸린 시간. 1분이 넘으면 「2분 6초」로 쓴다. */
function seconds(ms) {
  if (ms === null) return "";
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}초`;
  const total = Math.round(ms / 1000);
  return `${Math.floor(total / 60)}분${total % 60 === 0 ? "" : ` ${total % 60}초`}`;
}

/** 펼쳐 둔 줄(서브에이전트 줄 · 같은 도구 묶음). 요청을 옮겨 다녀도 펼친 채로 둔다. */
let openRows = new Set();
const disclosure = (key, summary, body, kind = "run") => `<details class="${kind}" data-open="${esc(key)}"${openRows.has(key) ? " open" : ""}>${summary}<div class="rbody">${body}</div></details>`;

/** 부른 도구 한 줄. 서브에이전트를 띄운 호출이면 펼쳐서 그 담당 안의 도구를 볼 수 있다. */
/** 도구 호출의 상태와 걸린 시간을 짧게. */
const toolTook = (tool) => (stopped(tool) ? "실행 안 됨" : tool.status === "running" ? "진행 중" : tool.status === "error" ? `실패 · ${seconds(tool.durationMs)}` : seconds(tool.durationMs));

function toolRow(tool) {
  const took = toolTook(tool);
  const flags = `${tool.name.startsWith("mcp__") ? '<span class="tag ok">MCP</span>' : ""}${stopped(tool) ? `<span class="tag no">${stopTag(tool)}</span>` : ""}`;
  const said = tool.description ? `<span class="said"> · ${esc(tool.description)}</span>` : "";
  const time = took ? `<span class="muted"> · ${took}</span>` : "";
  const mark = toolSvg(tool.name, 20, stopped(tool));
  const head = `${esc(toolTitle(tool))}${said}${flags}`;
  // 권한에 막힌 호출은 Claude가 받은 말을 함께 보인다.
  const told = tool.deniedMessage ? `<div class="denied">${esc(tool.deniedMessage)}</div>` : "";
  if (tool.name === "Bash") return codeRow(mark, `${head}${time}`, tool.summary) + told;
  if (tool.subagent) return runRow(mark, head, tool);
  // 서브에이전트 호출은 요약이 곧 설명이라 한 번만 보인다.
  const summary = tool.summary === tool.description ? "" : esc(tool.summary);
  // 세션마다 담당 기록은 최근 것부터 정해진 수만 읽는다. 넘쳐서 못 읽은 기록이 있으면 이 호출의 기록이 그 가운데 있을 수 있다.
  const missing = (tool.name === "Agent" || tool.name === "Task") && state.detail.subagentsOmitted > 0 ? `<span class="muted"> · 담당 기록이 많아 오래된 것은 읽지 않았어요</span>` : "";
  return row(mark, head, `${summary}${time}${missing}`, false, `${toolTitle(tool)}${tool.summary ? `\n${tool.summary}` : ""}`) + told;
}

/** 서브에이전트 줄: 접으면 담당이 부른 도구 아이콘 · 도구 수 · 토큰 · 일한 시간, 펼치면 담당 안에서 부른 도구(같은 도구는 묶음)와 토큰. */
function runRow(mark, head, tool) {
  const run = tool.subagent;
  const inner = runTools(run);
  const tokens = runTokens(run);
  const icons = [];
  for (const t of inner) if (!icons.some((name) => toolSpec(name).icon === toolSpec(t.name).icon)) icons.push(t.name);
  // 일한 시간은 담당 기록으로 잰다. 백그라운드 담당은 Agent 호출이 띄우자마자 끝나 호출 시간과 다르다.
  const worked = seconds(run.durationMs);
  const took = tool.status === "running" ? `진행 중${worked ? ` · ${worked}` : ""}` : tool.status === "error" ? `실패${worked ? ` · ${worked}` : ""}` : worked;
  const tokenText = tokens === null ? "" : ` · <span title="마지막 요청의 컨텍스트 ${num(tokens.context)} + 출력 ${num(tokens.output)}">${fmt(tokens.total)} 토큰</span>`;
  const sum = `<summary class="rsum"><span class="ricons">${icons.map((name) => toolSvg(name, 14)).join("")}</span>도구 ${inner.length}번${tokenText}${took ? ` · ${took}` : ""}</summary>`;
  const rows = toolGroups(inner).map((group) => (group.length === 1 ? toolRow(group[0]) : groupRow(tool.id, group))).join("") || `<div class="none">${tool.status === "running" ? "아직 부른 도구 없음" : "부른 도구 없음"}</div>`;
  const foot = tokens === null ? "" : `<div class="rfoot">요청 ${run.requests.length}번 · 컨텍스트 ${num(tokens.context)} · 출력 ${num(tokens.output)}${run.unreadable.length > 0 ? ` · 읽지 못한 줄 ${run.unreadable.length}` : ""}</div>`;
  const title = esc(`${toolTitle(tool)}${tool.description ? ` · ${tool.description}` : ""}`);
  return `<div class="row"><div class="m">${mark}</div><div class="tx"><div class="tt" title="${title}">${head}</div>${disclosure(`run:${tool.id}`, sum, `${rows}${foot}`)}</div></div>`;
}

/** 같은 도구(이름과 대상이 같은 것)끼리 처음 부른 차례대로 묶는다. */
function toolGroups(tools) {
  const groups = new Map();
  for (const tool of tools) {
    const key = toolTitle(tool);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(tool);
  }
  return [...groups.values()];
}

/** 같은 도구를 여러 번 부른 묶음 한 줄: 도구 이름 아래 「25번 · orderNumber: … 등」. 펼치면 한 번에 한 줄씩 입력과 걸린 시간을 보인다. */
function groupRow(runId, group) {
  const first = group[0];
  const failed = group.filter((tool) => tool.status === "error" || stopped(tool)).length;
  const running = group.filter((tool) => tool.status === "running").length;
  const flags = `${first.name.startsWith("mcp__") ? '<span class="tag ok">MCP</span>' : ""}${failed > 0 ? `<span class="tag no">실패 ${failed}</span>` : ""}`;
  // 모든 호출의 입력이 같은 이름 하나(「orderNumber: …」)면 이름은 요약에 한 번만 쓰고 줄마다 값만 보인다.
  const key = /^([^:·]+): /.exec(first.summary)?.[1];
  const shared = key !== undefined && group.every((tool) => tool.summary.startsWith(`${key}: `) && !tool.summary.includes(" · "));
  const input = (tool) => (shared ? tool.summary.slice(key.length + 2) : tool.summary);
  const sample = shared ? ` · 입력 ${esc(key)}` : first.summary ? ` · ${esc(first.summary)} 등` : "";
  const sum = `<summary class="rsum">${group.length}번${running > 0 ? ` · 진행 중 ${running}` : ""}${sample}</summary>`;
  // 묶음 안에서는 도구 이름이 같으니 입력과 시간만 보인다. 담당을 띄운 호출은 펼쳐 볼 수 있게 한 줄을 그대로 둔다.
  const calls = group
    .map((tool) => (tool.subagent ? toolRow(tool) : `<div class="call${tool.status === "error" || stopped(tool) ? " no" : ""}" title="${esc(tool.summary)}">${esc(input(tool)) || "입력 없음"}<span class="muted"> · ${toolTook(tool)}</span></div>`))
    .join("");
  return `<div class="row"><div class="m">${toolSvg(first.name, 20, failed > 0)}</div><div class="tx"><div class="tt" title="${esc(`${toolTitle(first)} × ${group.length}`)}">${esc(toolTitle(first))}${flags}</div>${disclosure(`group:${runId}:${toolTitle(first)}`, sum, calls, "run grp")}</div></div>`;
}

/** 고른 요청을 풀어 보인다: 얼마나 · 무엇이 더해졌나, 입력 · 출력 몸, 부른 도구, 돈 Hook, 새로 실린 지침. */
function detail(i) {
  const { R, ctx, cr, cw, inp, cause, turnAt, miss } = M;
  const r = R[i];
  const c = cause[i];
  const delta = i === 0 ? null : ctx[i] - ctx[i - 1];
  const deltaColor = c.kind === "block" ? C.block : c.kind === "tool" ? C.tool : c.kind === "compact" ? C.ink2 : c.kind === "talk" ? C.talk : C.ink;
  const deltaText = delta === null ? "" : `${delta >= 0 ? "+" : "-"}${num(Math.abs(delta))}`;
  let why;
  if (c.kind === "start") why = "시작 컨텍스트";
  else if (c.kind === "tool") why = `요청 ${R[i - 1].index}의 ${esc(toolTitle(c.tools[0]))} 결과${c.tools.length > 1 ? ` 외 ${c.tools.length - 1}` : ""}`;
  else if (c.kind === "block") why = `요청 ${R[i - 1].index}의 ${stopWords(c.tool)}`;
  else if (c.kind === "talk") why = `요청 ${R[i - 1].index}의 응답`;
  else why = `대화 압축 · ${num(ctx[i - 1])} → ${num(ctx[i])}`;
  if (r.prompt) why += " + 새 질문";

  // 입력: 캐시에서 읽은 것 · 새로 쓴 것 · 새 입력. 출력: Thinking · 글과 도구 호출.
  const out = r.tokens.output;
  const think = r.thinkingTokens === null ? null : Math.min(r.thinkingTokens, out);
  const rest = out - (think ?? 0);
  const added = miss[i] ? Math.min(Math.max(0, delta ?? 0), cw[i]) : cw[i];
  const rewritten = miss[i] ? cw[i] - added : 0;
  const writeFill = i === 0 ? "repeating-linear-gradient(135deg,#bfc4c7 0 3px,#e6e8e9 3px 6px)" : c.kind === "compact" ? C.talk : causeColor(c);
  const width = (v, total) => `width:${total === 0 ? 0 : Math.max(v > 0 ? 2 : 0, (v / total) * 100)}%`;
  const inputBar = `<div class="abar"><i style="${width(cr[i], ctx[i])};background:${C.pale}"></i>${rewritten > 0 ? `<i style="${width(rewritten, ctx[i])};background:repeating-linear-gradient(135deg,${C.ink} 0 3px,#fff 3px 6px)"></i>` : ""}<i style="${width(added, ctx[i])};background:${writeFill}"></i><i style="${width(inp[i], ctx[i])};background:${C.ink}"></i></div>`;
  const outputBar = `<div class="abar">${think === null ? "" : `<i style="${width(think, out)};background:${C.think}"></i>`}<i style="${width(rest, out)};background:${C.ink3}"></i></div>`;
  const share = ctx[i] === 0 ? 0 : Math.round((cr[i] / ctx[i]) * 100);
  const hour = r.cacheWrite1h !== null && r.cacheWrite1h > 0 ? ` · 1시간 캐시 ${num(r.cacheWrite1h)}` : "";
  const thinkTime = r.thinkingMs === null ? "" : ` · ${seconds(r.thinkingMs)}`;
  const body = `
    <div class="sec"><div class="sh"><span>입력 · 컨텍스트</span><b>${num(ctx[i])}</b></div>${inputBar}
      <div class="anums">
        <div><b>${share}%</b><span><u style="background:${C.pale};border:1px solid #bfc4c7"></u>캐시 읽음 ${num(cr[i])}</span></div>
        <div><b>${num(cw[i])}</b><span><u style="background:${writeFill}"></u>새로 씀${miss[i] ? " (미스)" : ""}${hour}</span></div>
        <div><b>${num(inp[i])}</b><span><u style="background:${C.ink}"></u>새 입력</span></div>
      </div></div>
    <div class="sec"><div class="sh"><span>출력</span><b>${num(out)}</b></div>${outputBar}
      <div class="anums">
        ${think === null ? "" : `<div><b style="color:${C.think}">${num(think)}</b><span><u style="background:${C.think}"></u>Thinking${thinkTime}</span></div>`}
        <div><b>${num(rest)}</b><span><u style="background:${C.ink3}"></u>글 · 도구 호출</span></div>
      </div></div>`;

  const tools = r.tools;
  let toolRows = tools.map(toolRow).join("");
  if (tools.length === 0) toolRows = `<div class="none">도구 없음${r.reply ? " · 답을 마침" : ""}</div>`;

  const hookRows = r.hooks.map((h, k) => {
    const role = hookRole(h.event);
    const tag = isBad(h) ? `<span class="tag no">${HOOK_OUTCOME[h.outcome]}</span>` : role === "into" ? (h.output !== null ? '<span class="tag in">글 넣음</span>' : '<span class="tag ok">글 없음</span>') : role === "gate" ? '<span class="tag ok">통과</span>' : '<span class="tag ok">끝난 뒤</span>';
    const took = h.durationMs === null ? "" : `<span class="muted" style="font-weight:500"> ${h.durationMs}ms</span>`;
    return row(hookSvg(role, h), `${k + 1}. ${esc(h.name)}<span class="muted" style="font-weight:500"> · ${esc(hookWhen(h))}</span>${tag}${took}`, h.output === null ? "" : esc(h.output), true, h.command);
  }).join("") || '<div class="none">이 요청에서 돈 Hook 없음</div>';

  const loads = [];
  for (const file of M.instrFiles) for (const load of file.loads) if (load.at === i) loads.push({ file, load });
  const instrRows = loads.map(({ file, load }) => row(diamond(C.doc), esc(file.path), `${esc(REASONS[load.reason] ?? load.reason)}${load.trigger ? ` · ${esc(baseName(load.trigger))}` : ""}`, true)).join("") || '<div class="none">새로 실린 지침 없음</div>';
  const active = M.instrFiles.filter((f) => f.loads.length > 0 && activeAt(M, f, i)).length;
  const instrHead = M.instrNote === null ? ` <span>· 지금 ${active} / ${M.instrFiles.length}</span>` : "";

  let turnStart = i;
  while (turnStart > 0 && !R[turnStart].prompt) turnStart -= 1;
  const prompt = R[turnStart].prompt;
  const turnCost = M.turnCost[turnStart];
  const promptBand = prompt
    ? `<div class="pband"><span class="pt${r.prompt ? "" : " old"}">${r.prompt ? "새 질문" : "이 턴의 질문"} ${turnAt[turnStart]} · 요청 ${R[turnStart].index}</span><span class="px${r.prompt ? "" : " old"}" title="${esc(prompt)}">${esc(prompt)}</span>${R[turnStart].skill ? `<span class="pskill">${toolSvg("Skill", 15)}Skill 불러옴 · ${esc(R[turnStart].skill)}</span>` : ""}</div>`
    : "";
  const cost = typeof r.costUSD === "number" ? `이 요청 <b>${usd(r.costUSD, 3)}</b><i>추정</i><br>` : "";
  const turn = turnCost === null || turnCost === undefined ? "" : `이 턴 <b>${usd(turnCost)}</b><i>추정</i>`;

  document.getElementById("detail").innerHTML = `${promptBand}<div class="dgrid">
    <div class="dnum">
      <div class="req">요청<em>${r.index}</em></div>
      <div class="delta" style="color:${deltaColor}">${delta === null ? num(ctx[0]) : deltaText}</div>
      <div class="why">${why}</div>${cost || turn ? `<div class="cst">${cost}${turn}</div>` : ""}
    </div>
    <div class="dcol anat"><h4>이 요청의 몸</h4>${body}</div>
    <div class="dcol"><h4>부른 도구${tools.length > 1 ? ` <span>· ${tools.length}개</span>` : ""}</h4>${toolRows}</div>
    <div class="dcol"><h4>Hook <span>· 돈 순서</span></h4>${hookRows}</div>
    <div class="dcol"><h4>새로 실린 지침${instrHead}</h4>${instrRows}</div></div>${replyBlock(r)}`;
}

/** 이 요청에서 Claude가 쓴 글. 도구 없이 글만 있으면 답을 마친 응답이다. 굵게 · 코드 · 목록만 살려 읽기 쉽게 보인다. */
function replyBlock(r) {
  if (!r.reply) return "";
  const lines = esc(r.reply)
    .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .split("\n")
    .map((line) => (/^\s*[-*] /.test(line) ? `<li>${line.replace(/^\s*[-*] /, "")}</li>` : line.trim() === "" ? "<br>" : `<p>${line}</p>`))
    .join("")
    .replace(/(<li>.*?<\/li>)+/g, (items) => `<ul>${items}</ul>`);
  const title = r.tools.length === 0 ? "응답" : "Claude가 쓴 글";
  return `<div class="reply"><h4>${title}</h4><div class="rtext">${lines}</div></div>`;
}

/** 머리의 모델 칩: 고른 요청을 처리한 모델 · effort. 기록에 없으면 감춘다. */
function showModel(i) {
  const r = M.R[i];
  if (r.model === null) {
    modelChip.hidden = true;
    return;
  }
  const run = M.runs.find((q) => i >= q.from && i <= q.to);
  modelChip.hidden = false;
  modelChip.className = `model${run !== undefined && M.runs.indexOf(run) > 0 ? " hi" : ""}`;
  modelChip.title = r.model;
  modelChip.innerHTML = `${esc(r.model.replace(/^claude-/, ""))}${r.effort === null ? "" : ` · effort ${esc(r.effort)}`}${run !== undefined && run.from > 0 ? `<small>요청 ${M.R[run.from].index}부터</small>` : ""}`;
}

function legend() {
  const sw = (color, text, extra) => `<span><i class="sw" style="background:${color};${extra ?? ""}"></i>${text}</span>`;
  const first = sw(C.pale, "캐시에서 읽음") + sw(C.tool, "새로 쓴 도구 결과") + sw(C.talk, "대화") + sw(C.block, "막힌 호출의 말") + sw(C.think, "Thinking") +
    sw(`repeating-linear-gradient(135deg,${C.ink} 0 2px,#fff 2px 4px)`, "캐시 다시 씀", `border:1px solid ${C.ink}`) +
    `<span><svg width="11" height="11" viewBox="-6 -6 12 12"><path d="M0-5L5 0 0 5-5 0z" fill="${C.doc}"/></svg>지침</span>`;
  const second = `<span class="muted">도구</span>${Object.values(CATS).map((cat) => `<span class="tk"><b>${cat.label}</b>${cat.members.map((m) => toolSvg(m, 15)).join("")}</span>`).join("")}`;
  document.getElementById("legend").innerHTML = `<div class="lg">${first}</div><div class="lg">${second}</div>`;
}

/** 머리의 숫자: 기록된 세션 비용, 컨텍스트, 실린 지침, Hook, 캐시. */
function showKpis() {
  const cost = state.detail.cost;
  const costKpi =
    cost === null
      ? '<div class="kpi" title="Claude Code는 세션이 끝날 때 비용을 기록합니다"><b>–</b><span>비용 · 끝나면 나옴</span></div>'
      : `<div class="kpi" title="${esc(Object.entries(cost.byModel).map(([m, v]) => `${m} ${usd(v)}`).join("  ·  "))}"><b>${usd(cost.totalUSD)}</b><span>비용${Object.keys(cost.byModel).length > 0 ? " · " : ""}${Object.entries(cost.byModel).map(([m, v]) => `${esc(m.replace(/^claude-/, ""))} ${usd(v)}`).join(" · ")}</span></div>`;
  const loadedText = M.instrNote === null ? `${M.loaded.length}<small>/ ${M.instrFiles.length}</small>` : "–";
  kpis.innerHTML = `${costKpi}
    <div class="kpi"><b>${fmt(M.ctx[0])} → ${fmt(M.ctx.at(-1))}</b><span>컨텍스트</span></div>
    <div class="kpi"><b>${loadedText}</b><span>실린 지침</span></div>
    <div class="kpi"><b>${M.hooks}${M.blockedN > 0 ? `<small><span class="bad">막음 ${M.blockedN}</span></small>` : ""}</b><span>Hook</span></div>${M.deniedN > 0 ? `
    <div class="kpi"><b><span class="bad">${M.deniedN}</span></b><span>권한 막음</span></div>` : ""}
    <div class="kpi"><b>${Math.round(M.cacheShare * 100)}%${M.missN > 0 ? `<small>미스 ${M.missN}</small>` : ""}</b><span>캐시 읽음</span></div>`;
}

// ── 세션 고르기 ──────────────────────────────────────

/** 갈라진 세션은 원본 밑에 들여 쓴다. */
function sessionMenu() {
  const children = new Map();
  for (const session of state.sessions) {
    if (session.branch === null) continue;
    const list = children.get(session.branch.parentId) ?? [];
    list.push(session);
    children.set(session.branch.parentId, list);
  }
  const known = new Set(state.sessions.map((session) => session.id));
  const item = (session, depth) => {
    const branchTag = session.branch === null ? "" : `<span class="badge tag">${session.branch.kind === "branch" ? "/branch" : "fork"}</span>`;
    const parentTag = children.has(session.id) ? '<span class="badge tag">원본</span>' : "";
    const empty = session.requestCount === 0;
    const rows = [
      `<li><button type="button" role="option" class="${depth > 0 ? "child" : ""}" data-session="${esc(session.id)}" aria-selected="${session.id === state.selectedId}">
        <span class="name${empty ? " empty-row" : ""}">${esc(sessionName(session))}</span>${parentTag}${branchTag}
        <span class="meta">${session.name ? `${esc(shortId(session.id))} · ` : ""}${session.updatedAt ? day(session.updatedAt) : "시각 없음"} · ${empty ? "요청 없음" : `요청 ${session.requestCount}`}</span>
      </button></li>`,
    ];
    for (const child of children.get(session.id) ?? []) rows.push(item(child, depth + 1));
    return rows.join("");
  };
  const roots = state.sessions.filter((session) => session.branch === null || !known.has(session.branch.parentId));
  return roots.map((session) => item(session, 0)).join("");
}

/** 머리: 세션 고르기, 비교 · 분석 전환. 재생 · 모델 · 숫자는 세션을 그릴 때 채운다. */
function renderHeader(analysis) {
  const has = state.sessions !== null && state.sessions.length > 0;
  pick.hidden = !has;
  if (has) {
    const current = state.sessions.find((session) => session.id === state.selectedId);
    pick.setAttribute("aria-expanded", String(state.menuOpen));
    pick.innerHTML = current === undefined ? '<span class="name">세션 고르기</span>' : `<span class="name">${esc(sessionName(current))}</span><span class="meta">요청 ${current.requestCount}</span><span class="meta">▾</span>`;
    pickMenu.hidden = !state.menuOpen;
    if (state.menuOpen) pickMenu.innerHTML = `<ul style="list-style:none;padding:0">${sessionMenu()}</ul>`;
  } else pickMenu.hidden = true;
  const branched = has && state.compare !== null;
  modeBox.hidden = !branched;
  if (branched) {
    modeBox.innerHTML = `<button type="button" data-mode="compare" aria-pressed="${state.compareMode}">원본과 비교</button><button type="button" data-mode="analysis" aria-pressed="${!state.compareMode}">세션 분석</button>`;
  }
  controls.hidden = !analysis;
  if (!analysis) {
    modelChip.hidden = true;
    kpis.innerHTML = "";
  }
}

// ── 빈 상태 · 오류 · 비교 ────────────────────────────

function emptySessions() {
  return `<section class="panel empty">
    <h2>아직 세션이 없어요</h2>
    <p>실습 설정 폴더에서 이 레포의 세션 기록을 찾지 못했어요. 아래 명령으로 Claude Code를 띄우면 요청이 생기는 대로 여기에 나타나요.</p>
    <code class="command">npm run claude</code>
    <span class="muted mono">찾는 곳 · ${esc(state.configDir)}</span>
  </section>`;
}

/** 읽지 못한 기록 줄은 맨 아래 한 줄로만 알린다. 펼치면 줄 번호와 이유가 나온다. */
function skippedLines(detail) {
  if (detail.unreadable.length === 0) return "";
  const items = detail.unreadable
    .map((problem) => `<li><span class="where">${problem.line}</span><strong>${problem.afterRequest === 0 ? "첫 요청 전" : `요청 ${problem.afterRequest} 뒤`}</strong><span class="why">${esc(problem.reason)}</span></li>`)
    .join("");
  return `<details class="skipped"><summary>기록에서 읽지 못한 줄 ${detail.unreadable.length}개 · ${detail.lineCount}줄 중</summary><ul class="problems">${items}</ul></details>`;
}

function heading(detail) {
  return `<div class="heading"><strong>${esc(sessionName(detail))}</strong><span>${detail.startedAt ? day(detail.startedAt) : ""}</span></div>`;
}

function tokenTitle(request) {
  const t = request.tokens;
  return `새 입력 ${t.input.toLocaleString()} · 캐시 쓰기 ${t.cacheWrite.toLocaleString()} · 캐시 읽기 ${t.cacheRead.toLocaleString()} · 출력 ${t.output.toLocaleString()}`;
}

function plainBar(request, max) {
  return `<div class="ctx" title="${esc(tokenTitle(request))}"><span style="width:${(contextOf(request) / max) * 100}%"></span></div>`;
}

function compareCard(id, label, rest, compare, max) {
  const rows = [];
  if (compare.sharedRequests > 0) rows.push(`<tr class="same"><td colspan="4">요청 1–${compare.sharedRequests} 두 세션이 같아요</td></tr>`);
  const length = Math.max(compare.parentRest.length, compare.childRest.length);
  for (let i = 0; i < length; i += 1) {
    const request = rest[i];
    const index = compare.sharedRequests + i + 1;
    if (request === undefined) rows.push(`<tr class="missing"><td colspan="4">요청 ${index} 없음</td></tr>`);
    else rows.push(`<tr class="request" aria-selected="${i === 0}"><td class="col-index">${request.index}</td><td class="col-time">${clock(request.at)}</td><td>${plainBar(request, max)}</td><td class="col-total right">${fmt(contextOf(request))}</td></tr>`);
  }
  if (length === 0) rows.push('<tr class="missing"><td colspan="4">갈라진 뒤 요청이 아직 없어요</td></tr>');
  return `<section class="panel"><div class="card-head">${esc(shortId(id))} <span class="badge tag">${label}</span></div><table><tbody>${rows.join("")}</tbody></table></section>`;
}

function compareView(compare) {
  const max = Math.max(1, ...[...compare.parentRest, ...compare.childRest].map(contextOf));
  const first = compare.sharedRequests + 1;
  const kind = compare.kind === "branch" ? "/branch" : "fork";
  const diff =
    compare.parentRest.length === 0 && compare.childRest.length === 0
      ? "갈라진 뒤 두 세션 모두 요청이 아직 없어요"
      : `요청 ${first}에서 처음 달라졌어요 · 원본은 ${esc(toolNames(compare.parentRest[0]))}, 분기는 ${esc(toolNames(compare.childRest[0]))}`;
  return `<div class="heading"><strong>${esc(shortId(compare.parentId))} 와 ${esc(shortId(compare.childId))} 비교</strong><span>· 갈라진 지점부터</span></div>
    <div class="compare">${compareCard(compare.parentId, "원본", compare.parentRest, compare, max)}${compareCard(compare.childId, kind, compare.childRest, compare, max)}</div>
    <p class="first-diff">${diff}</p>`;
}

// ── 한 세션 그리기 ───────────────────────────────────

function mountSession(detail) {
  const sc = scroller();
  const keep = sc !== null && mountedId === detail.id ? sc.scrollLeft : null;
  app.innerHTML = `<section class="panel chartcard">
      <div class="legend" id="legend"></div>
      <svg id="ov" xmlns="http://www.w3.org/2000/svg"></svg>
      <div class="scroller" id="scroll"><svg id="gut" xmlns="http://www.w3.org/2000/svg"></svg><svg id="plot" xmlns="http://www.w3.org/2000/svg"></svg></div>
    </section>
    <section class="panel detail" id="detail"></section>${skippedLines(detail)}`;
  M = prepare(detail, state.instructions);
  const at = M.R.findIndex((r) => r.index === state.selectedRequest);
  pinned = at === -1 ? M.n - 1 : at;
  hover = null;
  legend();
  buildPlot();
  buildOverview();
  const el = scroller();
  if (state.followRequest) el.scrollLeft = el.scrollWidth;
  else if (keep !== null) el.scrollLeft = keep;
  else reveal(pinned, false);
  mountedId = detail.id;
  renderHeader(true);
  showKpis();
  playButton.textContent = replay && timer !== null ? "Ⅱ 정지" : "▶ 재생";
  paint();
}

function render() {
  if (state.loadError !== null) {
    stopPlay();
    M = null;
    renderHeader(false);
    app.innerHTML = `<section class="panel empty"><h2>기록을 읽지 못했어요</h2><p>${esc(state.loadError)}</p><p>뷰어 터미널의 오류를 확인하고 npm run viewer를 다시 실행하세요.</p></section>`;
    return;
  }
  if (state.sessions === null) {
    renderHeader(false);
    app.innerHTML = '<p class="muted">불러오는 중…</p>';
    return;
  }
  const detail = state.detail;
  if (state.sessions.length === 0) {
    M = null;
    renderHeader(false);
    app.innerHTML = emptySessions();
    return;
  }
  if (detail === null) {
    M = null;
    renderHeader(false);
    app.innerHTML = "";
    return;
  }
  if (state.compare !== null && state.compareMode) {
    stopPlay();
    M = null;
    renderHeader(false);
    app.innerHTML = compareView(state.compare);
    return;
  }
  if (detail.requests.length === 0) {
    stopPlay();
    M = null;
    renderHeader(false);
    app.innerHTML = `${heading(detail)}<section class="panel"><p class="side-empty">아직 요청이 없어요. Claude Code에 첫 요청을 보내면 여기에 나타나요.</p></section>${skippedLines(detail)}`;
    return;
  }
  mountSession(detail);
}

// ── 이벤트 ───────────────────────────────────────────

document.addEventListener("click", (event) => {
  const target = event.target instanceof window.Element ? event.target : null;
  if (target === null) return;
  if (target.closest("#pick") !== null) {
    state.menuOpen = !state.menuOpen;
    renderHeader(M !== null);
    return;
  }
  const session = target.closest("[data-session]");
  if (session !== null) {
    stopPlay();
    replay = false;
    state.menuOpen = false;
    state.selectedId = session.dataset.session;
    state.followLatest = state.selectedId === state.sessions[0]?.id;
    state.selectedRequest = null;
    state.followRequest = true;
    state.compareMode = true;
    expanded = new Set();
    openRows = new Set();
    mountedId = null;
    void loadSelected()
      .then(() => {
        state.loadError = null;
      })
      .catch((error) => {
        state.loadError = error.message;
      })
      .then(render);
    return;
  }
  if (state.menuOpen && target.closest("#pickmenu") === null) {
    state.menuOpen = false;
    renderHeader(M !== null);
  }
  const mode = target.closest("[data-mode]");
  if (mode !== null) {
    state.compareMode = mode.dataset.mode === "compare";
    render();
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && state.menuOpen) {
    state.menuOpen = false;
    renderHeader(M !== null);
    return;
  }
  if (M === null || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === "ArrowRight") step(1);
  else if (event.key === "ArrowLeft") step(-1);
  else if (event.code === "Space" && !(event.target instanceof window.HTMLButtonElement)) {
    event.preventDefault();
    play();
  }
});

// 서브에이전트 줄 · 도구 묶음을 펼치고 접은 것을 기억한다. 카드는 요청을 옮길 때마다 다시 그려지기 때문이다. toggle은 거품이 일지 않아 잡기 단계에서 듣는다.
document.addEventListener(
  "toggle",
  (event) => {
    const key = event.target instanceof window.HTMLDetailsElement ? event.target.dataset.open : undefined;
    if (key === undefined) return;
    if (event.target.open) openRows.add(key);
    else openRows.delete(key);
  },
  true,
);

document.getElementById("prev").addEventListener("click", () => step(-1));
document.getElementById("next").addEventListener("click", () => step(1));
playButton.addEventListener("click", play);

// 가로 스크롤은 세션을 그릴 때마다 새로 생기는 칸이라, 문서에서 한 번만 듣는다.
document.addEventListener(
  "scroll",
  (event) => {
    if (G === null || !(event.target instanceof window.Element) || event.target.id !== "scroll") return;
    syncOverview();
    updateSticky();
    tip.style.display = "none";
  },
  true,
);

window.addEventListener("resize", () => {
  if (M === null) return;
  const left = scroller().scrollLeft;
  buildPlot();
  buildOverview();
  scroller().scrollLeft = left;
  paint();
});

function connect() {
  const events = new EventSource("/events");
  events.addEventListener("open", () => {
    live.hidden = false;
    live.dataset.state = "on";
    live.textContent = "실시간";
    void refreshAll();
  });
  events.addEventListener("error", () => {
    live.hidden = false;
    live.dataset.state = "off";
    live.textContent = "연결 끊김 · 뷰어를 다시 실행하세요";
  });
  events.addEventListener("change", (event) => {
    const ids = JSON.parse(event.data).ids;
    void (async () => {
      try {
        await loadSessions();
        if (state.followLatest || ids.includes(state.selectedId)) await loadSelected();
        state.loadError = null;
      } catch (error) {
        state.loadError = error.message;
      }
      render();
    })();
  });
}

render();
if (snapshot === null) connect();
else void refreshAll();
