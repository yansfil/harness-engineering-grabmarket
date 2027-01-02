import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { loadConfig } from "../api/src/config.ts";

const config = loadConfig();

/**
 * 바깥 시스템 콘솔(/_partners)은 개발 서버에서만 연다. 운영 빌드를 내주는 preview 서버는
 * 이 경로와 그 아래(화면 · API 프록시 모두)를 index.html로 돌리지 않고 HTTP 404로 답한다.
 */
function partnersConsoleOnlyInDev(): Plugin {
  return {
    name: "grabmarket:partners-console-only-in-dev",
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = decodedPath(req.url ?? "/");
        if (path === "/_partners" || path.startsWith("/_partners/")) {
          res.statusCode = 404;
          res.setHeader("Content-Type", "text/plain; charset=utf-8");
          res.end("Not Found");
          return;
        }
        next();
      });
    },
  };
}

function decodedPath(url: string): string {
  const pathname = (url.split(/[?#]/)[0] ?? "/").replace(/\/{2,}/g, "/").toLowerCase();
  try {
    return decodeURIComponent(pathname);
  } catch {
    return pathname;
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), partnersConsoleOnlyInDev()],
  server: {
    host: "127.0.0.1",
    port: config.webPort,
    strictPort: true,
    proxy: { "/api": `http://127.0.0.1:${config.apiPort}`, "/_partners/api": `http://127.0.0.1:${config.apiPort}` },
  },
  preview: { host: "127.0.0.1", port: config.webPort, strictPort: true },
  test: {
    name: "web",
    environment: "happy-dom",
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["./src/test-setup.ts"],
    // test-setup.ts의 대기 시간(10초)보다 길어야 한다.
    testTimeout: 30_000,
  },
});
