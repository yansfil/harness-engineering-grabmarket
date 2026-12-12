// npm run dev: API(node --watch)와 웹(Vite) 개발 서버를 함께 띄운다.
// 둘 중 하나가 끝나면 나머지도 끝내고, 먼저 끝난 쪽의 종료 코드로 끝난다. Ctrl+C면 둘 다 끝낸다.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const webDir = path.join(root, "apps", "web");
const viteBin = path.join(path.dirname(createRequire(path.join(webDir, "package.json")).resolve("vite/package.json")), "bin", "vite.js");

// 포트와 DB 경로는 두 자식 모두 API 설정 계약(apps/api/src/config.ts의 loadConfig)이 루트 .env에서 읽는다.
// 개발 서버는 개발 모드(APP_MODE=development)로 띄워 바깥 시스템 콘솔(/_partners)을 연다.
const env = { ...process.env, APP_MODE: "development" };
const children = [
  { name: "api", args: ["--watch", path.join(root, "apps", "api", "src", "main.ts")], cwd: root },
  { name: "web", args: [viteBin], cwd: webDir },
].map(({ name, args, cwd }) => ({ name, process: spawn(process.execPath, args, { cwd, env, stdio: "inherit" }) }));

let exitCode = null;
function stopAll(code) {
  if (exitCode === null) exitCode = code;
  for (const child of children) {
    if (child.process.exitCode === null && child.process.signalCode === null) child.process.kill();
  }
}

for (const child of children) {
  child.process.on("exit", (code, signal) => {
    if (exitCode === null) console.error(`[dev] ${child.name}이(가) 끝났습니다(${signal ?? code}). 나머지도 끕니다.`);
    stopAll(code ?? 1);
    if (children.every((c) => c.process.exitCode !== null || c.process.signalCode !== null)) process.exit(exitCode ?? 0);
  });
  child.process.on("error", (error) => {
    console.error(`[dev] ${child.name}을(를) 시작하지 못했습니다: ${error.message}`);
    stopAll(1);
  });
}

process.on("SIGINT", () => stopAll(0));
process.on("SIGTERM", () => stopAll(0));
