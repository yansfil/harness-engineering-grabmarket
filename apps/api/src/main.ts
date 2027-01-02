// API 서버 진입점: 설정 검사 → DB 열기·마이그레이션 → 조립 → loopback(127.0.0.1)에서만 듣기.
import { MCP_PATH } from "@grabmarket/contracts";
import { migrate, openDatabase } from "@grabmarket/db";
import { systemClock } from "@grabmarket/shared";
import { composeApp } from "./composition.ts";
import { loadConfig, loadPartnersConfig } from "./config.ts";
import { PARTNER_POINT_LATENCY_MS } from "./partners/domain/partner-point.ts";
import { startLegacyWorkers, stopLegacyWorkers } from "./legacy/legacyBootstrap.ts";

const HOST = "127.0.0.1";

const config = loadConfig();
const partners = loadPartnersConfig();
const db = openDatabase(config.databasePath);
migrate(db, systemClock);
const app = composeApp({ db, clock: systemClock, partners: { ...partners, pointCheckDelayMs: PARTNER_POINT_LATENCY_MS } });

const server = app.listen(config.apiPort, HOST, (error?: Error) => {
  if (error) {
    console.error(JSON.stringify({ event: "api_listen_failed", port: config.apiPort, error: error.message }));
    db.close();
    process.exit(1);
  }
  console.log(`그랩마켓 API: http://${HOST}:${config.apiPort}`);
  if (partners.consoleEnabled) console.log(`바깥 시스템 콘솔 API(개발 모드): http://${HOST}:${config.apiPort}/_partners/api`);
  if (partners.consoleEnabled) console.log(`상담원 MCP(개발 모드): http://${HOST}:${config.apiPort}${MCP_PATH}`);
  startLegacyWorkers();
});

function shutdown(): void {
  stopLegacyWorkers();
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
