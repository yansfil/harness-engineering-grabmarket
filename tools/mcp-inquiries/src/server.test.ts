// 문의 MCP 서버를 stdio로 띄워 실제 MCP 클라이언트로 부른다. 기대값은 server.ts 머리말의 약속에서 왔다:
// 도구는 둘뿐, 새 문의는 본문과 함께 상한까지, 초안을 저장하면 그 문의는 새 문의에서 빠지고 고객에게는 아무것도 가지 않는다.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { migrate, openDatabase } from "@grabmarket/db";
import { FixedClock } from "@grabmarket/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { composeServices } from "../../../apps/api/src/composition.ts";
import type { SessionUser } from "../../../apps/api/src/shared/domain/session-user.ts";
import { MAX_INQUIRIES } from "./inquiry-tools.ts";

const INQUIRIES = MAX_INQUIRIES + 2;
const directory = mkdtempSync(path.join(tmpdir(), "mcp-inquiries-test-"));
const databasePath = path.join(directory, "test.sqlite");
let client: Client;

function text(result: Awaited<ReturnType<Client["callTool"]>>): string {
  const [first] = result.content as { type: string; text: string }[];
  return first?.text ?? "";
}

async function listNew(): Promise<{ total: number; items: { id: number; title: string; body: string }[]; truncated: boolean }> {
  return JSON.parse(text(await client.callTool({ name: "list_new_inquiries", arguments: {} }))) as { total: number; items: { id: number; title: string; body: string }[]; truncated: boolean };
}

function sentMessages(): number {
  const db = openDatabase(databasePath);
  const { n } = db.prepare("SELECT COUNT(*) AS n FROM partner_messages").get() as { n: number };
  db.close();
  return n;
}

beforeAll(async () => {
  const clock = new FixedClock("2026-11-14T03:00:00.000Z");
  const db = openDatabase(databasePath);
  migrate(db, clock);
  const insertUser = db.prepare("INSERT INTO users (id, email, name, role, password_hash, phone, address, created_at) VALUES (?, ?, ?, ?, 'x', ?, ?, ?)");
  insertUser.run(2, "customer1@grabmarket.test", "김하늘", "customer", "010-1234-5678", "서울특별시 한울구 새벽로 12", clock.now().toISOString());
  insertUser.run(4, "agent@grabmarket.test", "박서윤", "agent", null, null, clock.now().toISOString());
  const customer: SessionUser = { id: 2, email: "customer1@grabmarket.test", name: "김하늘", role: "customer", phone: "010-1234-5678", address: "서울특별시 한울구 새벽로 12" };
  const { support } = composeServices({ db, clock });
  for (let index = 1; index <= INQUIRIES; index += 1) {
    clock.advance(60_000);
    support.ask(customer, { idempotencyKey: `test-${String(index)}`, category: "delivery", orderId: null, title: `배송 문의 ${String(index)}`, body: `본문 ${String(index)}`, photoIds: [] });
  }
  db.close();
  client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.resolve(import.meta.dirname, "server.ts")], env: { DATABASE_PATH: databasePath } }));
}, 30_000);

afterAll(async () => {
  await client.close();
  rmSync(directory, { recursive: true, force: true });
});

describe("문의 MCP 서버(stdio)", () => {
  it("도구는 list_new_inquiries, save_draft_answer 둘뿐이다", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(["list_new_inquiries", "save_draft_answer"]);
  });

  it("새 문의를 최근 것부터 상한까지 본문과 함께 주고, 전체 수와 잘렸는지를 알려 준다", async () => {
    const listed = await listNew();

    expect(listed.total).toBe(INQUIRIES);
    expect(listed.truncated).toBe(true);
    expect(listed.items).toHaveLength(MAX_INQUIRIES);
    expect(listed.items[0]).toMatchObject({ title: `배송 문의 ${String(INQUIRIES)}`, body: `본문 ${String(INQUIRIES)}` });
  });

  it("초안을 저장하면 답변 중이 되어 새 문의에서 빠지고, 고객에게는 아무것도 보내지 않는다", async () => {
    const [target] = (await listNew()).items;
    if (target === undefined) throw new Error("새 문의가 없습니다");
    const messagesBefore = sentMessages();

    const saved = JSON.parse(text(await client.callTool({ name: "save_draft_answer", arguments: { inquiryId: target.id, body: "확인해서 안내해 드릴게요." } }))) as unknown;

    expect(saved).toEqual({ inquiryId: target.id, status: "working", draftAnswer: "확인해서 안내해 드릴게요." });
    const after = await listNew();
    expect(after.total).toBe(INQUIRIES - 1);
    expect(after.items.map((item) => item.id)).not.toContain(target.id);
    expect(sentMessages()).toBe(messagesBefore);
  });

  it("빈 초안과 없는 문의는 거절한다", async () => {
    expect((await client.callTool({ name: "save_draft_answer", arguments: { inquiryId: 1, body: "   " } })).isError).toBe(true);
    expect((await client.callTool({ name: "save_draft_answer", arguments: { inquiryId: 9_999, body: "초안" } })).isError).toBe(true);
  });
});
