import {
  INQUIRY_PAGE_SIZE,
  MCP_PATH,
  McpOpenInquiriesResultSchema,
  McpRefundStatusResultSchema,
  McpSentMessagesResultSchema,
  McpTrackParcelResultSchema,
} from "@grabmarket/contracts";
import type { Database } from "@grabmarket/db";
import type { Express } from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createTestApp, givePoints, NOW } from "./support/test-app.ts";

function rpc(app: Express, method: string, params: unknown = {}) {
  return request(app).post(MCP_PATH).set("Accept", "application/json, text/event-stream").send({ jsonrpc: "2.0", id: 1, method, params });
}

async function callTool(app: Express, name: string, args: Record<string, unknown> = {}) {
  const response = await rpc(app, "tools/call", { name, arguments: args }).expect(200);
  return (response.body as { result: { isError?: boolean; structuredContent?: unknown } }).result;
}

/** 고객 2(김하늘)의 문의 한 건. id가 클수록 늦게 들어온 것 */
function insertInquiry(db: Database, id: number, status: "new" | "working" | "answered"): void {
  const at = new Date(new Date(NOW).getTime() + id * 1000).toISOString();
  db.prepare(
    "INSERT INTO support_inquiries (id, customer_id, idempotency_key, category, status, title, body, created_at, updated_at) VALUES (?, 2, ?, 'delivery', 'new', ?, ?, ?, ?)",
  ).run(id, `key-${String(id)}`, `문의 ${String(id)}`, "언제 오나요", at, at);
  if (status === "working") db.prepare("UPDATE support_inquiries SET status = 'working', assignee_id = 4 WHERE id = ?").run(id);
  if (status === "answered") {
    db.prepare("UPDATE support_inquiries SET status = 'answered', assignee_id = 4, answered_by = 4, answer_body = '답', answered_at = ? WHERE id = ?").run(at, id);
  }
}

describe("상담원 MCP(/mcp)", () => {
  it("서버 이름은 grabmarket-cs이고 읽기 전용 도구 넷만 연다", async () => {
    const { app } = createTestApp();
    const init = await rpc(app, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } }).expect(200);
    expect(init.body).toMatchObject({ result: { serverInfo: { name: "grabmarket-cs" } } });

    const list = await rpc(app, "tools/list").expect(200);
    const { tools } = (list.body as { result: { tools: { name: string; annotations: { readOnlyHint: boolean } }[] } }).result;
    expect(tools.map((tool) => [tool.name, tool.annotations.readOnlyHint])).toEqual([
      ["open_inquiries", true],
      ["track_parcel", true],
      ["sent_messages", true],
      ["refund_status", true],
    ]);
  });

  it("개발 모드가 아니면 404다", async () => {
    const { app } = createTestApp({ devMode: false });
    await rpc(app, "tools/list").expect(404);
  });

  it("브라우저(Origin)와 다른 Host의 요청은 403, GET은 405다", async () => {
    const { app } = createTestApp();
    await rpc(app, "tools/list").set("Origin", "http://evil.example").expect(403);
    await rpc(app, "tools/list").set("Host", "evil.example").expect(403);
    await request(app).get(MCP_PATH).expect(405);
  });

  it("open_inquiries는 답변 완료를 빼고 새 문의, 답변 중 순서로 상한까지 돌려준다", async () => {
    const { app, db } = createTestApp();
    insertInquiry(db, 1, "working");
    insertInquiry(db, 2, "answered");
    for (let id = 3; id < 3 + INQUIRY_PAGE_SIZE; id++) insertInquiry(db, id, "new");

    const first = McpOpenInquiriesResultSchema.parse((await callTool(app, "open_inquiries")).structuredContent);
    expect(first.inquiries).toHaveLength(INQUIRY_PAGE_SIZE);
    expect(first).toMatchObject({ totalOpen: INQUIRY_PAGE_SIZE + 1, nextPage: 2 });
    expect(first.inquiries[0]).toMatchObject({ status: "새 문의", body: "언제 오나요", orderNumber: null, orderStatus: null });

    const second = McpOpenInquiriesResultSchema.parse((await callTool(app, "open_inquiries", { page: 2 })).structuredContent);
    expect(second.inquiries.map((inquiry) => [inquiry.inquiryId, inquiry.status])).toEqual([[1, "답변 중"]]);
    expect(second.nextPage).toBeNull();
  });

  it("track_parcel은 그 주문의 송장을 돌려주고, 없으면 빈 목록이다", async () => {
    const { app, db } = createTestApp();
    db.prepare("INSERT INTO partner_parcels (tracking_no, courier_code, order_number, registered_at) VALUES ('123456789012', 'cj', 'GM-TEST-1', ?)").run(NOW);

    const found = McpTrackParcelResultSchema.parse((await callTool(app, "track_parcel", { orderNumber: "GM-TEST-1" })).structuredContent);
    expect(found.parcels).toEqual([expect.objectContaining({ trackingNo: "123456789012", delivered: false })]);
    const missing = McpTrackParcelResultSchema.parse((await callTool(app, "track_parcel", { orderNumber: "GM-NONE" })).structuredContent);
    expect(missing.parcels).toEqual([]);
  });

  it("sent_messages는 문의한 고객에게 보낸 알림과 실패 이유를 돌려주고, 없는 문의는 오류다", async () => {
    const { app, db } = createTestApp();
    insertInquiry(db, 1, "new");
    db.prepare(
      "INSERT INTO partner_messages (channel, recipient, template, body, result, failure_reason, sender, created_at) VALUES ('alimtalk', '010-1234-5678', '주문 접수', '접수', 'failed', '카카오톡 아님', 'test', ?)",
    ).run(NOW);

    const sent = McpSentMessagesResultSchema.parse((await callTool(app, "sent_messages", { inquiryId: 1 })).structuredContent);
    expect(sent.messages).toEqual([expect.objectContaining({ result: "failed", failureReason: "카카오톡 아님" })]);
    expect((await callTool(app, "sent_messages", { inquiryId: 99 })).isError).toBe(true);
  });

  it("refund_status는 문의에 걸린 주문의 결제 · 환불 금액, 카드 결제, 포인트 잔액과 그 주문의 포인트 내역을 돌려준다", async () => {
    const { app, db } = createTestApp();
    db.prepare(
      "INSERT INTO orders (id, order_number, customer_id, status, subtotal, shipping_fee, total, payment_method, recipient_name, recipient_phone, shipping_address, idempotency_key, created_at, updated_at) VALUES (7, 'GM-TEST-7', 2, 'delivered', 20000, 3000, 23000, 'card', '김하늘', '010-1234-5678', '서울', 'order-7', ?, ?)",
    ).run(NOW, NOW);
    db.prepare("INSERT INTO order_payments (order_id, coupon_discount, point_used, paid_amount, refunded_amount, created_at, updated_at) VALUES (7, 1000, 2000, 20000, 5000, ?, ?)").run(NOW, NOW);
    db.prepare(
      "INSERT INTO partner_payments (id, idempotency_key, order_number, amount, cancelled_amount, status, card_label, approved_at, updated_at) VALUES ('pay_7', 'pay-7', 'GM-TEST-7', 20000, 5000, 'partially_cancelled', '신한 1234', ?, ?)",
    ).run(NOW, NOW);
    givePoints(db, 2, 700);
    db.prepare("INSERT INTO point_ledger (user_id, kind, amount, balance_after, order_id, memo, created_at) VALUES (2, 'use', 2000, 0, 7, NULL, ?)").run(NOW);
    db.prepare("INSERT INTO point_ledger (user_id, kind, amount, balance_after, order_id, memo, created_at) VALUES (2, 'refund', 500, 500, 7, '부분 환불', ?)").run(NOW);
    insertInquiry(db, 1, "new");
    db.prepare("UPDATE support_inquiries SET order_id = 7 WHERE id = 1").run();

    const found = McpRefundStatusResultSchema.parse((await callTool(app, "refund_status", { inquiryId: 1 })).structuredContent);
    expect(found.order).toMatchObject({ orderNumber: "GM-TEST-7", couponDiscount: 1000, pointUsed: 2000, paidAmount: 20000, refundedTotal: 5000 });
    expect(found.cardPayments).toEqual([{ paymentId: "pay_7", status: "partially_cancelled", amount: 20000, cancelledAmount: 5000 }]);
    expect(found.points.balance).toBe(700);
    expect(found.points.orderEntries.map((entry) => [entry.kind, entry.amount])).toEqual([
      ["use", -2000],
      ["refund", 500],
    ]);
    expect((await callTool(app, "refund_status", { inquiryId: 99 })).isError).toBe(true);
  });
});
