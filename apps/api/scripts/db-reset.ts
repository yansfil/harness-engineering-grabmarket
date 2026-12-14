// npm run db:reset: DB의 모든 테이블을 지우고 마이그레이션과 시드를 다시 적용한다.
// 시드의 「지금」(기준 시각)은 돌린 시각에서 정한다: 지금보다 미래가 아닌 가장 가까운 00:00Z(한국 09:00).
// 그래서 언제 돌려도 데이터는 「조금 전까지의 기록」이고, 건수 · 상태 · 사람 · 금액은 늘 같으며 날짜만 돌린 날을 따라간다.
// 끝에 기준 시각과 시드 내용의 해시를 보여 준다. 같은 기준 시각(한국 시각으로 같은 날 9시 이후)에 돌리면 해시도 같다.
import { fingerprintDatabase, openDatabase } from "@grabmarket/db";
import { loadConfig } from "../src/config.ts";
import { seedBaseDateAt } from "../src/seed/seed-clock.ts";
import { resetAndSeedDatabase } from "../src/seed/seed-database.ts";

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

const { databasePath } = loadConfig();
const baseDate = seedBaseDateAt(new Date());
const db = openDatabase(databasePath);
try {
  const startedAt = performance.now();
  resetAndSeedDatabase(db, baseDate);
  const { hash, rowCounts } = fingerprintDatabase(db);
  const seconds = ((performance.now() - startedAt) / 1000).toFixed(1);
  const baseText = new Date(baseDate.getTime() + KST_OFFSET_MS).toISOString().slice(0, 16).replace("T", " ");
  console.log(`DB를 다시 채웠습니다 (${seconds}초): ${databasePath}`);
  console.log(`기준 시각: ${baseText} (한국 시각). 시드 데이터는 이 시각까지의 기록입니다.`);
  console.log(`행 수: ${Object.entries(rowCounts).map(([table, count]) => `${table} ${count}`).join(", ")}`);
  console.log(`시드 해시: ${hash} (기준 ${baseText.slice(0, 10)})`);
} finally {
  db.close();
}
