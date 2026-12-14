import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { preview, type PreviewServer } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// 운영 빌드를 내주는 서버(apps/web/vite.config.ts 그대로의 vite preview)에 실제 HTTP로 묻는다.
const webRoot = path.resolve(import.meta.dirname, "../apps/web");
const outDir = mkdtempSync(path.join(tmpdir(), "web-preview-test-"));
let server: PreviewServer;
let base = "";

beforeAll(async () => {
  writeFileSync(path.join(outDir, "index.html"), "<!doctype html><title>그랩마켓</title><div id=\"root\"></div>");
  server = await preview({
    root: webRoot,
    configFile: path.join(webRoot, "vite.config.ts"),
    logLevel: "silent",
    build: { outDir },
    preview: { port: 0, strictPort: false, open: false },
  });
  const address = server.httpServer.address() as AddressInfo;
  base = `http://127.0.0.1:${String(address.port)}`;
}, 30_000);

afterAll(async () => {
  await server.close();
  rmSync(outDir, { recursive: true, force: true });
});

describe("운영 웹 서버의 /_partners", () => {
  it("콘솔 화면 · 하위 경로 · API 프록시 경로는 GET과 HEAD 모두 404다", async () => {
    for (const route of ["/_partners", "/_partners/", "/_partners/parcels", "/_partners/outbox?q=1", "/_partners/api/payments", "/_Partners", "/%5Fpartners/outbox", "//_partners"]) {
      for (const method of ["GET", "HEAD"]) {
        expect({ route, method, status: (await fetch(base + route, { method })).status }).toEqual({ route, method, status: 404 });
      }
    }
  });

  it("다른 화면 경로는 그대로 앱 HTML을 준다", async () => {
    for (const route of ["/", "/orders", "/_partnersx"]) {
      const response = await fetch(base + route);
      expect({ route, status: response.status }).toEqual({ route, status: 200 });
      expect(await response.text()).toContain("그랩마켓");
    }
  });
});
