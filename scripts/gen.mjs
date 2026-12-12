// npm run gen: packages/contracts의 zod 스키마에서 OpenAPI 문서와 타입 파일을 다시 만든다.
// 만든 파일은 커밋한다. 커밋된 것과 다르면 packages/contracts/src/generate.test.ts가 실패한다.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { renderGenerated } from "../packages/contracts/src/generate.ts";

const root = path.resolve(import.meta.dirname, "..");
for (const [relative, content] of Object.entries(renderGenerated())) {
  const file = path.join(root, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
  console.log(`${relative} (${Buffer.byteLength(content).toLocaleString("ko-KR")}바이트)`);
}
