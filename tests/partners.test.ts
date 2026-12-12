import {
  buildPath,
  OrderResponseSchema,
  PartnerMessageListResponseSchema,
  PartnerParcelListResponseSchema,
  PartnerPaymentDetailResponseSchema,
  PartnerPaymentListResponseSchema,
  PartnerWebhookResendResponseSchema,
  ROUTES,
} from "@grabmarket/contracts";
import type { Database } from "@grabmarket/db";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { composePartners, DEFAULT_PARTNERS } from "../apps/api/src/composition.ts";
import { SqliteUnitOfWork } from "../apps/api/src/shared/infra/sqlite-unit-of-work.ts";
import { FixedClock } from "@grabmarket/shared";
import { ACCOUNT, createTestApp, givePoints, loginAs, NOW, orderBody, pointBalance, PRODUCT } from "./support/test-app.ts";

function composedPartners(db: Database) {
  return composePartners(db, new FixedClock(NOW), new SqliteUnitOfWork(db), { ...DEFAULT_PARTNERS, pointCheckDelayMs: 0 });
}

type Agent = Awaited<ReturnType<typeof loginAs>>;

/** 주문서 결제(/api/checkout)로 주문하고 주문 번호와 id를 돌려준다. */
async function checkout(customer: Agent, extra: Record<string, unknown> = {}, key: string = crypto.randomUUID()): Promise<{ id: number; number: string; total: number }> {
  const response = await customer.post("/api/checkout").send({ ...orderBody([{ productId: PRODUCT.tangerine, quantity: 1 }], key), ...extra });
  expect(response.status).toBeLessThan(300);
  const { order } = OrderResponseSchema.parse(response.body);
  return { id: order.id, number: order.orderNumber, total: order.total };
}

function pgPaymentIdOf(db: Database, orderId: number): string | null {
  const row = db.prepare("SELECT pg_payment_id FROM order_payments WHERE order_id = ?").get(orderId) as { pg_payment_id: string | null } | undefined;
  if (row === undefined) throw new Error(`주문 ${String(orderId)}의 결제 내역이 없습니다`);
  return row.pg_payment_id;
}

function receiptsOf(db: Database, paymentId: string): { type: string }[] {
  return db.prepare("SELECT type FROM payment_webhook_receipts WHERE payment_id = ? ORDER BY received_at, rowid").all(paymentId) as { type: string }[];
}

/** 주문의 첫 줄 상품 하나를 반품 신청해 둔다(신청 화면 대신 DB에 바로). */
function requestReturn(db: Database, orderId: number, requestNo: string): { id: number; amount: number } {
  const item = db.prepare("SELECT id, product_id, product_name, unit_price FROM order_items WHERE order_id = ?").get(orderId) as { id: number; product_id: number; product_name: string; unit_price: number };
  const id = Number(
    db
      .prepare("INSERT INTO return_requests (request_no, order_id, user_id, kind, reason_code, detail, state, refund_amount, created_at) VALUES (?, ?, 2, 'return', 'damaged', NULL, 'requested', ?, ?)")
      .run(requestNo, orderId, item.unit_price, "2026-11-14T03:00:00.000Z").lastInsertRowid,
  );
  db.prepare("INSERT INTO return_request_items (return_id, order_item_id, product_id, product_name, quantity, amount) VALUES (?, ?, ?, ?, 1, ?)").run(id, item.id, item.product_id, item.product_name, item.unit_price);
  return { id, amount: item.unit_price };
}

function refundedOf(db: Database, orderId: number): number {
  return (db.prepare("SELECT refunded_amount FROM order_payments WHERE order_id = ?").get(orderId) as { refunded_amount: number }).refunded_amount;
}

async function paymentDetail(app: Parameters<typeof request>[0], paymentId: string) {
  return PartnerPaymentDetailResponseSchema.parse((await request(app).get(buildPath(ROUTES.partnerPayment, { paymentId })).expect(200)).body);
}

describe("주문서 결제와 가짜 결제사", () => {
  it("결제하면 결제사가 승인하고 결제 완료 웹훅을 보내며, 같은 멱등 키로 다시 보내도 거래는 하나다", async () => {
    const { app, db } = createTestApp();
    const customer = await loginAs(app, ACCOUNT.customerA);
    const key = crypto.randomUUID();

    const order = await checkout(customer, {}, key);
    await checkout(customer, {}, key);

    const paymentId = pgPaymentIdOf(db, order.id);
    expect(paymentId).toMatch(/^pay_/);
    const detail = await paymentDetail(app, paymentId ?? "");
    expect(detail.payment).toMatchObject({ orderNumber: order.number, amount: order.total, status: "approved", webhookCount: 1 });
    expect(detail.idempotencyKey).toBe(`order-${order.number}`);
    expect(receiptsOf(db, paymentId ?? "")).toEqual([{ type: "payment.approved" }]);
    const list = PartnerPaymentListResponseSchema.parse((await request(app).get(ROUTES.partnerPayments).query({ q: order.number }).expect(200)).body);
    expect(list.payments.map((payment) => payment.id)).toEqual([paymentId]);
  });

  it("쿠폰 · 포인트 결제는 포인트를 뺀 금액만 승인받고, 포인트로 다 내면 결제사를 거치지 않는다", async () => {
    const { app, db } = createTestApp();
    givePoints(db, 2, 100_000);
    const customer = await loginAs(app, ACCOUNT.customerA);

    const partly = await checkout(customer, { usePoints: 3000 });
    const fully = await checkout(customer, { usePoints: 17_900 + 3000 });

    const partlyId = pgPaymentIdOf(db, partly.id);
    expect((await paymentDetail(app, partlyId ?? "")).payment.amount).toBe(partly.total - 3000);
    expect(fully.total).toBe(17_900 + 3000);
    expect(pgPaymentIdOf(db, fully.id)).toBeNull();
  });

  it("주문을 취소하면 결제사 거래가 전부 취소되고 취소 웹훅을 받는다", async () => {
    const { app, db } = createTestApp();
    const customer = await loginAs(app, ACCOUNT.customerA);
    const order = await checkout(customer);
    const paymentId = pgPaymentIdOf(db, order.id) ?? "";

    await customer.post(buildPath(ROUTES.orderCancel, { orderId: order.id })).send({}).expect(200);

    expect((await paymentDetail(app, paymentId)).payment).toMatchObject({ status: "cancelled", cancelledAmount: order.total, webhookCount: 2 });
    expect(receiptsOf(db, paymentId)).toEqual([{ type: "payment.approved" }, { type: "payment.cancelled" }]);
  });

  it("반품을 승인하면 환불 금액만큼 부분 취소한다", async () => {
    const { app, db } = createTestApp();
    const customer = await loginAs(app, ACCOUNT.customerA);
    const admin = await loginAs(app, ACCOUNT.admin);
    const order = await checkout(customer, { items: [{ productId: PRODUCT.tangerine, quantity: 2 }] });
    const returned = requestReturn(db, order.id, "RT-TEST-1");

    await admin.post(`/api/admin/returns/${String(returned.id)}/approve`).send({}).expect(200);

    const detail = await paymentDetail(app, pgPaymentIdOf(db, order.id) ?? "");
    expect(detail.payment).toMatchObject({ status: "partially_cancelled", cancelledAmount: returned.amount });
    expect(detail.cancels).toEqual([expect.objectContaining({ amount: returned.amount, reason: "반품 RT-TEST-1" })]);
    expect(refundedOf(db, order.id)).toBe(returned.amount);
  });

  it("포인트를 섞어 낸 주문의 반품은 카드 남은 금액만큼 결제사에서 취소하고 나머지는 포인트로 되돌리며, 다시 승인해도 한 번만이다", async () => {
    const { app, db } = createTestApp();
    givePoints(db, 2, 20_000);
    const customer = await loginAs(app, ACCOUNT.customerA);
    const admin = await loginAs(app, ACCOUNT.admin);
    const order = await checkout(customer, { usePoints: 20_000 }); // 17,900원 + 배송비 3,000원 = 포인트 20,000P + 카드 900원
    const returned = requestReturn(db, order.id, "RT-TEST-2");
    expect(returned.amount).toBe(17_900);
    const balanceBefore = pointBalance(db, 2); // 카드 900원에 대한 적립분만 남아 있다

    await admin.post(`/api/admin/returns/${String(returned.id)}/approve`).send({}).expect(200);
    await admin.post(`/api/admin/returns/${String(returned.id)}/approve`).send({}).expect(200);

    const detail = await paymentDetail(app, pgPaymentIdOf(db, order.id) ?? "");
    expect(detail.payment).toMatchObject({ amount: 900, cancelledAmount: 900, status: "cancelled" });
    expect(detail.cancels.map((cancel) => cancel.amount)).toEqual([900]);
    expect(pointBalance(db, 2) - balanceBefore).toBe(17_000);
    expect(db.prepare("SELECT kind, amount, memo FROM point_ledger WHERE order_id = ? AND kind = 'refund'").all(order.id)).toEqual([{ kind: "refund", amount: 17_000, memo: "반품 환불 RT-TEST-2" }]);
    expect(db.prepare("SELECT refunded_amount, refunded_points FROM order_payments WHERE order_id = ?").get(order.id)).toEqual({ refunded_amount: 900, refunded_points: 17_000 });
    const extras = (await customer.get(`/api/order-extras/${String(order.id)}`).expect(200)).body as { payment: { refundedAmount: number; refundedPoints: number; refundStatus: string } };
    expect(extras.payment).toMatchObject({ refundedAmount: 900, refundedPoints: 17_000, refundStatus: "partial" });

    await admin.post("/api/admin/notification-queue/flush").send({}).expect(200);
    const notice = db.prepare("SELECT body FROM notifications WHERE type = 'return_approved' AND user_id = 2").all() as { body: string }[];
    expect(notice.map((row) => row.body)).toEqual([expect.stringContaining("카드 900원 · 포인트 17,000P 환불")]);
  });

  it("카드와 쓴 포인트로도 다 돌려줄 수 없는 환불(쿠폰 몫, 콘솔에서 먼저 취소한 거래)은 승인하지 않고 아무것도 바꾸지 않는다", async () => {
    const { app, db } = createTestApp();
    const customer = await loginAs(app, ACCOUNT.customerA);
    const admin = await loginAs(app, ACCOUNT.admin);
    await admin.post("/api/admin/coupons").send({ name: "테스트 쿠폰", code: "TEST5000", minOrderAmount: 0, endsAt: "2026-12-31", issueLimit: 10, discountAmount: 5000 }).expect(201);
    const withCoupon = await checkout(customer, { couponCode: "TEST5000" }); // 카드 15,900원, 쿠폰 5,000원
    const consoleCancelled = await checkout(customer);
    await request(app).post(buildPath(ROUTES.partnerPaymentCancel, { paymentId: pgPaymentIdOf(db, consoleCancelled.id) ?? "" })).send({}).expect(200);

    const balanceBefore = pointBalance(db, 2);
    for (const [order, requestNo, remainingText] of [
      [withCoupon, "RT-TEST-3", "카드 남은 15,900원 · 포인트 남은 0P"],
      [consoleCancelled, "RT-TEST-4", "카드 남은 0원 · 포인트 남은 0P"],
    ] as const) {
      const returned = requestReturn(db, order.id, requestNo);
      const before = await paymentDetail(app, pgPaymentIdOf(db, order.id) ?? "");

      const response = await admin.post(`/api/admin/returns/${String(returned.id)}/approve`).send({}).expect(409);

      expect(response.body).toMatchObject({ error: { code: "RETURN_REFUND_OVER_PAID" } });
      expect(JSON.stringify(response.body)).toContain(remainingText);
      expect(db.prepare("SELECT state FROM return_requests WHERE id = ?").get(returned.id)).toEqual({ state: "requested" });
      expect(db.prepare("SELECT refunded_amount, refunded_points FROM order_payments WHERE order_id = ?").get(order.id)).toEqual({ refunded_amount: 0, refunded_points: 0 });
      expect(await paymentDetail(app, pgPaymentIdOf(db, order.id) ?? "")).toEqual(before);
    }
    expect(pointBalance(db, 2)).toBe(balanceBefore);
  });
});

describe("/_partners 콘솔 API", () => {
  it("웹훅 다시 보내기는 같은 이벤트를 다시 보내고, 그랩마켓은 한 번만 받는다", async () => {
    const { app, db } = createTestApp();
    const customer = await loginAs(app, ACCOUNT.customerA);
    const paymentId = pgPaymentIdOf(db, (await checkout(customer)).id) ?? "";

    const resent = PartnerWebhookResendResponseSchema.parse((await request(app).post(buildPath(ROUTES.partnerPaymentWebhookResend, { paymentId })).expect(200)).body);

    expect(resent).toMatchObject({ type: "payment.approved", responseStatus: 200 });
    expect(resent.detail.payment.webhookCount).toBe(2);
    expect(receiptsOf(db, paymentId)).toEqual([{ type: "payment.approved" }]);
  });

  it("결제 취소는 남은 금액을 모두 취소하고, 다시 눌러도 한 번만 반영된다", async () => {
    const { app, db } = createTestApp();
    const customer = await loginAs(app, ACCOUNT.customerA);
    const order = await checkout(customer);
    const paymentId = pgPaymentIdOf(db, order.id) ?? "";
    const path = buildPath(ROUTES.partnerPaymentCancel, { paymentId });

    await request(app).post(path).expect(200);
    const again = PartnerPaymentDetailResponseSchema.parse((await request(app).post(path).expect(200)).body);

    expect(again.payment).toMatchObject({ status: "cancelled", cancelledAmount: order.total, webhookCount: 2 });
    expect(again.cancels).toHaveLength(1);
  });

  it("주문 고객에게 보낸 알림톡이 발신함에 남고, 끝자리 0인 번호는 알림톡이 실패한다", async () => {
    const { app, db } = createTestApp();
    db.prepare("UPDATE users SET phone = '010-1234-5670' WHERE id = 3").run();
    const admin = await loginAs(app, ACCOUNT.admin);
    const first = await checkout(await loginAs(app, ACCOUNT.customerA));
    const second = await checkout(await loginAs(app, ACCOUNT.customerB));

    await admin.post("/api/admin/notification-queue/flush").send({}).expect(200);

    const outbox = PartnerMessageListResponseSchema.parse((await request(app).get(ROUTES.partnerMessages).query({ channel: "alimtalk" }).expect(200)).body);
    expect(outbox.messages.map((message) => [message.to, message.template, message.result, message.failureReason])).toEqual([
      ["010-1234-5670", "주문 접수", "failed", "카카오톡 아님"],
      ["010-1234-5678", "주문 접수", "sent", null],
    ]);
    // 앱 밖에서 읽는 알림톡은 주문 번호를 다 적는다
    expect(outbox.messages.map((message) => message.body.includes(`주문 ${second.number}`) || message.body.includes(`주문 ${first.number}`))).toEqual([true, true]);
    const queue = db.prepare("SELECT user_id, state, notification_id FROM notification_queue ORDER BY id").all() as { user_id: number; state: string; notification_id: number | null }[];
    expect(queue.map((row) => [row.user_id, row.state])).toEqual([
      [2, "sent"],
      [3, "failed"],
    ]);
    expect(queue.every((row) => row.notification_id !== null)).toBe(true);
  });

  it("송장을 등록하면 택배사 송장 목록에 단계와 함께 보인다", async () => {
    const { app } = createTestApp();
    const admin = await loginAs(app, ACCOUNT.admin);
    const order = await checkout(await loginAs(app, ACCOUNT.customerA));
    await admin.post(buildPath(ROUTES.adminOrderStatus, { orderId: order.id })).send({ status: "preparing" }).expect(200);

    await admin.post("/api/admin/shipments").send({ orderId: order.id, courierCode: "HU", trackingNo: "hu-5521-0087-4401" }).expect(201);

    const parcels = PartnerParcelListResponseSchema.parse((await request(app).get(ROUTES.partnerParcels).query({ q: order.number }).expect(200)).body);
    expect(parcels.parcels).toEqual([expect.objectContaining({ trackingNo: "HU-5521-0087-4401", courierName: "한울택배(가상)", orderNumber: order.number, delivered: false })]);
  });

  it("없는 거래 번호는 404이고, 콘솔에서 먼저 취소한 거래의 주문도 고객이 취소할 수 있다", async () => {
    const { app, db } = createTestApp();
    const customer = await loginAs(app, ACCOUNT.customerA);
    const order = await checkout(customer);
    const paymentId = pgPaymentIdOf(db, order.id) ?? "";
    const missing = await request(app).get(buildPath(ROUTES.partnerPayment, { paymentId: "pay_ZZZZZZZZZZ" })).expect(404);
    expect(JSON.stringify(missing.body)).toContain("결제사 거래를 찾을 수 없습니다.");
    await request(app).post(buildPath(ROUTES.partnerPaymentCancel, { paymentId })).expect(200);

    await customer.post(buildPath(ROUTES.orderCancel, { orderId: order.id })).send({}).expect(200);

    const detail = await paymentDetail(app, paymentId);
    expect(detail.payment).toMatchObject({ status: "cancelled", cancelledAmount: order.total });
    expect(detail.cancels).toHaveLength(1);
  });

  it("남은 금액보다 많이 부분 취소하면 409로 거절하고 거래는 그대로다", async () => {
    const { app, db } = createTestApp();
    const order = await checkout(await loginAs(app, ACCOUNT.customerA));
    const paymentId = pgPaymentIdOf(db, order.id) ?? "";
    const { payments } = composedPartners(db);

    expect(() => payments.cancel(paymentId, { idempotencyKey: "too-much", amount: order.total + 1, reason: "시험" })).toThrow(expect.objectContaining({ code: "PAYMENT_NOT_CANCELLABLE" }));
    expect((await paymentDetail(app, paymentId)).payment).toMatchObject({ status: "approved", cancelledAmount: 0 });
  });

  it("개발 모드가 아니면 /_partners/api의 모든 경로가 404다", async () => {
    const { app } = createTestApp({ devMode: false });
    const paymentId = "pay_ABCDEFGHJK";
    for (const path of [ROUTES.partnerPayments, buildPath(ROUTES.partnerPayment, { paymentId }), ROUTES.partnerParcels, ROUTES.partnerMessages]) {
      await request(app).get(path).expect(404);
    }
    for (const path of [buildPath(ROUTES.partnerPaymentCancel, { paymentId }), buildPath(ROUTES.partnerPaymentWebhookResend, { paymentId })]) {
      await request(app).post(path).expect(404);
    }
  });
});
