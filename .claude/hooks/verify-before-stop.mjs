#!/usr/bin/env node
// Stop: 끝내기 전에 npm run verify가 통과해야 한다. 실패하면 로그 끝을 주고 돌려보낸다. 같은 상태는 다시 돌리지 않고, 돌려보내기는 3번까지다.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const MAX_BLOCKS = 3;
const input = JSON.parse(readFileSync(0, "utf8"));
const cwd = process.env.CLAUDE_PROJECT_DIR ?? input.cwd ?? process.cwd();
const git = (...args) => spawnSync("git", args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).stdout ?? "";

// 지금 코드 상태의 지문: 커밋 + 커밋 안 한 변경 + 새 파일 내용
const untracked = git("ls-files", "-o", "--exclude-standard", "-z").split("\0").filter((name) => name !== "" && !name.startsWith(".work/"));
const hash = createHash("sha1").update(git("rev-parse", "HEAD")).update(git("diff", "HEAD"));
for (const name of untracked) hash.update(name).update(readFileSync(join(cwd, name)));
const state = hash.digest("hex");

const passFile = join(tmpdir(), `grabmarket-verify-pass-${createHash("sha1").update(cwd).digest("hex").slice(0, 8)}`);
if (existsSync(passFile) && readFileSync(passFile, "utf8") === state) process.exit(0);

const countFile = join(tmpdir(), `grabmarket-verify-blocks-${input.session_id}`);
const blocks = existsSync(countFile) ? Number(readFileSync(countFile, "utf8")) : 0;

const run = spawnSync("npm", ["run", "verify"], { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
if (run.status === 0) {
  writeFileSync(passFile, state);
  process.exit(0);
}
if (blocks >= MAX_BLOCKS) {
  process.stdout.write(JSON.stringify({ systemMessage: `npm run verify가 ${String(MAX_BLOCKS)}번 돌려보낸 뒤에도 실패해 끝내도록 둡니다. 실패한 채로 끝났어요.` }));
  process.exit(0);
}
writeFileSync(countFile, String(blocks + 1));
const tail = `${run.stdout}\n${run.stderr}`.trim().split("\n").slice(-40).join("\n");
process.stdout.write(JSON.stringify({ decision: "block", reason: `npm run verify가 실패했어요(${String(blocks + 1)}/${String(MAX_BLOCKS)}번째 돌려보냄). 끝내지 말고 아래 실패를 고친 뒤 다시 돌려 통과를 확인하세요. 기대값을 약하게 고치지 마세요.\n\n${tail}` }));
