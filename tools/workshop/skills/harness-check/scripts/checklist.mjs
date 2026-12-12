// 점검표(references/checklist.md)를 읽어 항목 목록으로 바꾼다. scan.mjs와 report.mjs가 같이 쓴다.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const CHECKLIST_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "references", "checklist.md");

export const KINDS = ["빈곳", "안티", "선택"];
export const OWNERS = ["스캔", "기록", "읽기"];
export const GAP_RESULTS = ["있음", "일부", "없음", "확인불가", "해당없음"];
export const ANTI_RESULTS = ["걸림", "의심", "깨끗", "확인불가", "해당없음"];
// 선택은 상황에 따라 쓰는 기능이라 있으면 불을 켜고, 없어도 점수에서 빼지 않는다.
export const OPTION_RESULTS = ["있음", "없음", "확인불가", "해당없음"];

/** 표 한 줄을 칸으로 나눈다. `\|`는 칸 구분이 아니라 글자다. */
function splitRow(line) {
  const cells = [];
  let cell = "";
  const body = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  for (let i = 0; i < body.length; i++) {
    if (body[i] === "\\" && body[i + 1] === "|") {
      cell += "|";
      i++;
    } else if (body[i] === "|") {
      cells.push(cell.trim());
      cell = "";
    } else {
      cell += body[i];
    }
  }
  cells.push(cell.trim());
  return cells;
}

/**
 * 층(`## N층 · 이름`) 아래에 칸(`### id · 이름`)이, 칸 아래에 항목 표가 온다. 층과 칸은 바로 아래 `역할:` 한 줄을 가진다.
 * 층은 1층부터 차례로 쓴다. 칸과 항목은 자기 층 번호(`floor`)를 가진다.
 */
export function parseChecklist(text) {
  const floors = [];
  const areas = [];
  const items = [];
  let floor = null;
  let area = null;
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    const floorMatch = /^## (\d+)층 · (.+)$/.exec(line);
    if (floorMatch) {
      const no = Number(floorMatch[1]);
      if (no !== floors.length + 1) throw new Error(`점검표 ${index + 1}줄: ${no}층이 나올 차례가 아닙니다. 층은 1층부터 차례로 씁니다.`);
      floor = { no, name: floorMatch[2].trim(), role: "", areas: [] };
      floors.push(floor);
      area = null;
      continue;
    }
    const areaMatch = /^### ([a-z0-9-]+) · (.+)$/.exec(line);
    if (areaMatch) {
      if (!floor) throw new Error(`점검표 ${index + 1}줄: 칸 "${areaMatch[1]}"이 층(## N층 · 이름) 밖에 있습니다.`);
      if (areas.some((a) => a.id === areaMatch[1])) throw new Error(`점검표 ${index + 1}줄: 칸 "${areaMatch[1]}"이 두 번 나옵니다.`);
      area = { id: areaMatch[1], title: areaMatch[2].trim(), floor: floor.no, role: "", items: [] };
      floor.areas.push(area);
      areas.push(area);
      continue;
    }
    const roleMatch = /^역할: (.+)$/.exec(line);
    if (roleMatch && (area ?? floor)) {
      (area ?? floor).role = roleMatch[1].trim();
      continue;
    }
    if (line.startsWith("## ")) {
      floor = null;
      area = null;
      continue;
    }
    if (!line.startsWith("|")) continue;
    const cells = splitRow(line);
    if (cells[0] === "id" || /^-+$/.test(cells[0])) continue;
    if (!area) throw new Error(`점검표 ${index + 1}줄: 칸(### id · 이름) 밖에 항목이 있습니다.`);
    if (cells.length !== 7) throw new Error(`점검표 ${index + 1}줄: 칸이 ${cells.length}개입니다. 7개여야 합니다.`);
    const [id, kind, title, owner, rule, firstStep, why] = cells;
    if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`점검표 ${index + 1}줄: id "${id}"가 형식에 맞지 않습니다.`);
    if (!KINDS.includes(kind)) throw new Error(`점검표 ${index + 1}줄: 종류 "${kind}"는 ${KINDS.join("·")} 중 하나여야 합니다.`);
    if (!OWNERS.includes(owner)) throw new Error(`점검표 ${index + 1}줄: 담당 "${owner}"는 ${OWNERS.join("·")} 중 하나여야 합니다.`);
    if (items.some((item) => item.id === id)) throw new Error(`점검표 ${index + 1}줄: id "${id}"가 두 번 나옵니다.`);
    const item = { id, kind, title, owner, rule, firstStep, why, area: area.id, floor: area.floor };
    area.items.push(item);
    items.push(item);
  }
  if (!floors.length) throw new Error("점검표에 층이 하나도 없습니다.");
  const empty = floors.filter((f) => !f.areas.length).map((f) => `${f.no}층`);
  if (empty.length) throw new Error(`점검표: ${empty.join(", ")}에 칸이 없습니다.`);
  const roleless = [...floors.map((f) => ({ name: `${f.no}층`, role: f.role })), ...areas.map((a) => ({ name: a.id, role: a.role }))].filter((x) => !x.role).map((x) => x.name);
  if (roleless.length) throw new Error(`점검표: ${roleless.join(", ")}에 「역할:」 줄이 없습니다.`);
  return { floors, areas, items };
}

export function loadChecklist(file = CHECKLIST_PATH) {
  return parseChecklist(fs.readFileSync(file, "utf8"));
}

export function allowedResults(kind) {
  if (kind === "안티") return ANTI_RESULTS;
  return kind === "선택" ? OPTION_RESULTS : GAP_RESULTS;
}
