import {
  AnswerInquiryResponseSchema,
  ApiErrorResponseSchema,
  buildPath,
  InboxResponseSchema,
  InquiryDetailResponseSchema,
  InquiryPhotoUploadResponseSchema,
  KeepReviewResponseSchema,
  MeResponseSchema,
  OrderReviewsResponseSchema,
  ReviewReportQueueResponseSchema,
  ReviewResponseSchema,
  ReviewVisibilityResponseSchema,
  MyInquiriesResponseSchema,
  MyInquiryResponseSchema,
  OrderResponseSchema,
  ReplyTemplatesResponseSchema,
  ROUTES,
  SupportSummaryResponseSchema,
} from "@grabmarket/contracts";
import type { Database } from "@grabmarket/db";
import type { Express } from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { ACCOUNT, createTestApp, loginAs, NOW, orderBody, PRODUCT } from "./support/test-app.ts";

type Agent = Awaited<ReturnType<typeof loginAs>>;

/** 주문서 결제로 주문한다. 결제사 거래가 생긴다. */
async function checkout(customer: Agent): Promise<{ id: number; orderNumber: string }> {
  const response = await customer.post("/api/checkout").send(orderBody([{ productId: PRODUCT.tangerine, quantity: 2 }]));
  expect(response.status).toBeLessThan(300);
  const { order } = OrderResponseSchema.parse(response.body);
  return { id: order.id, orderNumber: order.orderNumber };
}

function ask(customer: Agent, orderId: number | null, key: string = crypto.randomUUID()) {
  return customer.post(ROUTES.myInquiries).send({
    idempotencyKey: key,
    category: "return_refund",
    orderId,
    title: "감귤 한 상자가 눌려서 왔어요",
    body: "두 상자 중 한 상자만 눌려서 왔어요. 그것만 환불되나요?",
  });
}

function addTemplate(db: Database): number {
  return Number(
    db
      .prepare("INSERT INTO support_reply_templates (category, title, body, sort_order, updated_at) VALUES ('return_refund', '반품 접수 안내', ?, 1, ?)")
      .run("{고객명} 고객님, 주문 {주문번호}의 {상품명} 반품을 도와드릴게요.", NOW).lastInsertRowid,
  );
}

function messagesTo(db: Database, phone: string): { template: string; result: string; failure_reason: string | null }[] {
  return db.prepare("SELECT template, result, failure_reason FROM partner_messages WHERE recipient = ? AND template = '문의 답변' ORDER BY id").all(phone) as {
    template: string;
    result: string;
    failure_reason: string | null;
  }[];
}

/** 한 번 정해진 고객 기록 하나에 문의를 남긴 상태를 만든다. */
async function seededInquiry(app: Express) {
  const customer = await loginAs(app, ACCOUNT.customerA);
  const order = await checkout(customer);
  const { inquiry } = MyInquiryResponseSchema.parse((await ask(customer, order.id).expect(201)).body);
  return { customer, order, inquiry };
}

describe("상담원 역할과 권한", () => {
  it("상담원은 문의함 · 문의 상세 · 답변 템플릿 · 리뷰 신고 처리에 들어가고, 정산 · 쿠폰 발행 · 배치 API는 403이다", async () => {
    const { app, db } = createTestApp();
    const { inquiry } = await seededInquiry(app);
    addTemplate(db);
    const agent = await loginAs(app, ACCOUNT.agent);
    const me = await agent.get(ROUTES.me).expect(200);
    expect(MeResponseSchema.parse(me.body).user.role).toBe("agent");

    await agent.get(ROUTES.supportSummary).expect(200);
    await agent.get(ROUTES.supportInquiries).expect(200);
    await agent.get(buildPath(ROUTES.supportInquiry, { inquiryId: inquiry.id })).expect(200);
    await agent.get(ROUTES.supportTemplates).expect(200);
    await agent.get(ROUTES.adminReviewReports).expect(200);

    await agent.get("/api/admin/settlements/daily").expect(403);
    await agent.get("/api/admin/settlements/monthly").expect(403);
    await agent.post("/api/admin/coupons").send({ name: "상담원 쿠폰", code: "AGENT1000", minOrderAmount: 0, endsAt: "2026-12-31", issueLimit: 10, discountAmount: 1000 }).expect(403);
    await agent.get("/api/admin/batch-runs").expect(403);
    await agent.get("/api/admin/batch-health").expect(403);
    expect(db.prepare("SELECT COUNT(*) AS n FROM coupons WHERE code = 'AGENT1000'").get()).toEqual({ n: 0 });
  });

  it("운영자는 상담원 API도 쓰고, 고객은 403, 로그인 전이면 401이다", async () => {
    const { app } = createTestApp();
    const { customer, inquiry } = await seededInquiry(app);
    const admin = await loginAs(app, ACCOUNT.admin);
    const detailPath = buildPath(ROUTES.supportInquiry, { inquiryId: inquiry.id });

    await admin.get(ROUTES.supportInquiries).expect(200);
    await admin.get(detailPath).expect(200);
    await admin.get(ROUTES.supportTemplates).expect(200);
    await admin.get(ROUTES.adminReviewReports).expect(200);

    for (const path of [ROUTES.supportSummary, ROUTES.supportInquiries, detailPath, ROUTES.supportTemplates, ROUTES.adminReviewReports]) {
      await customer.get(path).expect(403);
      await request(app).get(path).expect(401);
    }
    await customer.post(buildPath(ROUTES.supportInquiryAnswer, { inquiryId: inquiry.id })).send({ body: "제가 답할게요", templateId: null }).expect(403);
  });

  it("상담원 · 운영자는 고객 전용인 1:1 문의 쓰기와 내 문의에 들어갈 수 없다", async () => {
    const { app } = createTestApp();
    for (const email of [ACCOUNT.agent, ACCOUNT.admin]) {
      const staff = await loginAs(app, email);
      await staff.get(ROUTES.myInquiries).expect(403);
      await ask(staff, null).expect(403);
    }
  });
});

describe("고객 문의 → 상담원 답변 → 고객 알림", () => {
  it("고객이 남긴 문의가 문의함에 새 문의로 오고, 상세에 그 고객의 주문 · 결제사 거래 · 송장 · 보낸 알림이 함께 나온다", async () => {
    const { app, db } = createTestApp();
    const { order, inquiry } = await seededInquiry(app);
    const tracking = "SB602144719035";
    db.prepare("INSERT INTO partner_parcels (tracking_no, courier_code, order_number, registered_at, delivered_at) VALUES (?, 'SB', ?, ?, NULL)").run(tracking, order.orderNumber, "2026-11-13T00:00:00.000Z");
    db.prepare("INSERT INTO partner_messages (channel, recipient, template, body, result, failure_reason, sender, created_at) VALUES ('alimtalk', '010-1234-5678', '주문 접수', '주문이 접수됐어요', 'sent', NULL, 'notifications 모듈', ?)").run(NOW);
    const agent = await loginAs(app, ACCOUNT.agent);

    const inbox = InboxResponseSchema.parse((await agent.get(ROUTES.supportInquiries).query({ status: "new" }).expect(200)).body);
    expect(inbox.rows.map((row) => [row.id, row.status, row.customerName, row.orderNumber])).toEqual([[inquiry.id, "new", "김*늘", order.orderNumber]]);
    expect(inbox.counts).toEqual({ all: 1, new: 1, working: 0, answered: 0 });

    const detail = InquiryDetailResponseSchema.parse((await agent.get(buildPath(ROUTES.supportInquiry, { inquiryId: inquiry.id })).expect(200)).body);
    expect(detail.customer).toMatchObject({ name: "김하늘", phone: "010-1234-5678", address: "서울특별시 한울구 새벽로 12, 302호", orderCount: 1, inquiryCount: 1 });
    expect(detail.order).toMatchObject({ orderNumber: order.orderNumber, items: [{ productName: "제주 감귤 3kg", quantity: 2, lineTotal: 35_800 }], paidAmount: 35_800 });
    expect(detail.payments).toHaveLength(1);
    expect(detail.payments[0]).toMatchObject({ status: "approved", amount: 35_800 });
    expect(detail.parcels.map((parcel) => parcel.trackingNo)).toEqual([tracking]);
    expect(detail.messages.map((message) => message.template)).toContain("주문 접수");
  });

  it("답변하면 고객 번호로 알림톡이 나가 발신함에 남고, 고객의 내 문의에 답변이 보인다", async () => {
    const { app, db } = createTestApp();
    const { customer, order, inquiry } = await seededInquiry(app);
    const templateId = addTemplate(db);
    const agent = await loginAs(app, ACCOUNT.agent);
    const answerPath = buildPath(ROUTES.supportInquiryAnswer, { inquiryId: inquiry.id });
    const body = `김하늘 고객님, 주문 ${order.orderNumber}의 제주 감귤 3kg 반품을 도와드릴게요.`;

    const answered = AnswerInquiryResponseSchema.parse((await agent.post(answerPath).send({ body, templateId }).expect(200)).body);
    expect(answered.repeated).toBe(false);
    expect(answered.inquiry.answer?.notification).toEqual({ result: "sent", failureReason: null, sentAt: expect.any(String) as string });
    expect(answered.inquiry).toMatchObject({ status: "answered", assignee: { name: "박서윤" }, answer: { body, agentName: "박서윤", templateId } });
    expect(messagesTo(db, "010-1234-5678")).toEqual([{ template: "문의 답변", result: "sent", failure_reason: null }]);
    expect(answered.messages[0]?.template).toBe("문의 답변");

    const mine = MyInquiriesResponseSchema.parse((await customer.get(ROUTES.myInquiries).expect(200)).body);
    expect(mine.inquiries.map((item) => [item.status, item.answer?.body])).toEqual([["answered", body]]);

    const templates = ReplyTemplatesResponseSchema.parse((await agent.get(ROUTES.supportTemplates).expect(200)).body);
    expect(templates.templates.map((template) => [template.title, template.usedLast30Days])).toEqual([["반품 접수 안내", 1]]);
  });

  it("같은 답변을 다시 보내면 알림을 다시 보내지 않고 처음 알림의 결과를 보이며, 다른 답변이면 409로 거절한다", async () => {
    const { app, db } = createTestApp();
    const { inquiry } = await seededInquiry(app);
    db.prepare("UPDATE users SET phone = '010-1234-5670' WHERE id = 2").run();
    const agent = await loginAs(app, ACCOUNT.agent);
    const answerPath = buildPath(ROUTES.supportInquiryAnswer, { inquiryId: inquiry.id });

    await agent.post(answerPath).send({ body: "확인해 드렸어요.", templateId: null }).expect(200);
    const again = AnswerInquiryResponseSchema.parse((await agent.post(answerPath).send({ body: "확인해 드렸어요.", templateId: null }).expect(200)).body);
    expect(again.repeated).toBe(true);
    expect(again.inquiry.answer?.notification).toMatchObject({ result: "failed", failureReason: "카카오톡 아님" });
    const conflict = await agent.post(answerPath).send({ body: "다른 답변이에요.", templateId: null }).expect(409);
    expect(ApiErrorResponseSchema.parse(conflict.body).error.code).toBe("INQUIRY_ALREADY_ANSWERED");
    expect(messagesTo(db, "010-1234-5670")).toHaveLength(1);
  });

  it("끝자리 0 번호의 고객에게는 알림톡이 실패로 남고, 답변은 그대로 저장된다", async () => {
    const { app, db } = createTestApp();
    const { inquiry } = await seededInquiry(app);
    db.prepare("UPDATE users SET phone = '010-1234-5670' WHERE id = 2").run();
    const agent = await loginAs(app, ACCOUNT.agent);

    const answered = AnswerInquiryResponseSchema.parse(
      (await agent.post(buildPath(ROUTES.supportInquiryAnswer, { inquiryId: inquiry.id })).send({ body: "답변드려요.", templateId: null }).expect(200)).body,
    );
    expect(answered.inquiry.answer?.notification).toMatchObject({ result: "failed", failureReason: "카카오톡 아님" });
    expect(answered.inquiry.status).toBe("answered");
    expect(messagesTo(db, "010-1234-5670")).toEqual([{ template: "문의 답변", result: "failed", failure_reason: "카카오톡 아님" }]);
  });

  it("고객 번호가 없으면 알림톡 없이 답변만 남고, 답변에 보내지 않았다고 남는다", async () => {
    const { app, db } = createTestApp();
    const { inquiry } = await seededInquiry(app);
    db.prepare("UPDATE users SET phone = NULL WHERE id = 2").run();
    const agent = await loginAs(app, ACCOUNT.agent);

    const answered = AnswerInquiryResponseSchema.parse(
      (await agent.post(buildPath(ROUTES.supportInquiryAnswer, { inquiryId: inquiry.id })).send({ body: "답변드려요.", templateId: null }).expect(200)).body,
    );
    expect(answered).toMatchObject({ repeated: false, inquiry: { status: "answered", answer: { notification: null } } });
    expect(db.prepare("SELECT COUNT(*) AS n FROM partner_messages WHERE template = '문의 답변'").get()).toEqual({ n: 0 });
  });

  it("나에게 배정하고 답변 중으로 두면 담당과 저장한 답변이 남고, 문의함을 담당으로 거를 수 있다", async () => {
    const { app } = createTestApp();
    const { inquiry } = await seededInquiry(app);
    const agent = await loginAs(app, ACCOUNT.agent);

    const assigned = InquiryDetailResponseSchema.parse((await agent.post(buildPath(ROUTES.supportInquiryAssign, { inquiryId: inquiry.id })).expect(200)).body);
    expect(assigned.inquiry).toMatchObject({ status: "working", assignee: { name: "박서윤" }, draftAnswer: null });
    const drafted = InquiryDetailResponseSchema.parse(
      (await agent.post(buildPath(ROUTES.supportInquiryDraft, { inquiryId: inquiry.id })).send({ body: "회수 일정 확인 중" }).expect(200)).body,
    );
    expect(drafted.inquiry.draftAnswer).toBe("회수 일정 확인 중");

    const mine = InboxResponseSchema.parse((await agent.get(ROUTES.supportInquiries).query({ assignee: "me" }).expect(200)).body);
    const none = InboxResponseSchema.parse((await agent.get(ROUTES.supportInquiries).query({ assignee: "none" }).expect(200)).body);
    expect(mine.rows.map((row) => [row.id, row.assigneeName])).toEqual([[inquiry.id, "박서윤"]]);
    expect(none.rows).toEqual([]);
    const summary = SupportSummaryResponseSchema.parse((await agent.get(ROUTES.supportSummary).expect(200)).body);
    expect(summary.newInquiries).toBe(0);
  });

  it("같은 키로 다시 보낸 문의는 하나만 남고, 남의 주문을 고르면 404다", async () => {
    const { app, db } = createTestApp();
    const customerA = await loginAs(app, ACCOUNT.customerA);
    const order = await checkout(customerA);
    const key = crypto.randomUUID();
    const first = MyInquiryResponseSchema.parse((await ask(customerA, order.id, key).expect(201)).body);
    const second = MyInquiryResponseSchema.parse((await ask(customerA, order.id, key).expect(200)).body);
    expect(second.inquiry.id).toBe(first.inquiry.id);

    const customerB = await loginAs(app, ACCOUNT.customerB);
    await ask(customerB, order.id).expect(404);
    expect(db.prepare("SELECT COUNT(*) AS n FROM support_inquiries").get()).toEqual({ n: 1 });
  });
});

describe("리뷰 신고 처리", () => {
  /** 고객 A가 배송 완료 주문에 리뷰를 쓰고 고객 B가 신고한 상태 */
  async function reportedReview(app: Express) {
    const admin = await loginAs(app, ACCOUNT.admin);
    const a = await loginAs(app, ACCOUNT.customerA);
    const b = await loginAs(app, ACCOUNT.customerB);
    const reviewIds: number[] = [];
    for (const rating of [1, 5]) {
      const placed = OrderResponseSchema.parse((await a.post(ROUTES.orders).send(orderBody([{ productId: PRODUCT.tangerine, quantity: 1 }])).expect(201)).body);
      for (const status of ["preparing", "shipping", "delivered"]) await admin.post(buildPath(ROUTES.adminOrderStatus, { orderId: placed.order.id })).send({ status }).expect(200);
      const { targets } = OrderReviewsResponseSchema.parse((await a.get(buildPath(ROUTES.orderReviews, { orderId: placed.order.id })).expect(200)).body);
      const body = { orderItemId: targets[0]?.orderItemId, rating, body: "판매자 이름 걸고 장사하세요. 다들 사지 마세요.", photoIds: [] };
      const { review } = ReviewResponseSchema.parse((await a.post(ROUTES.reviews).send(body).expect(201)).body);
      await b.post(buildPath(ROUTES.reviewReports, { reviewId: review.id })).send({ reason: "abuse" }).expect(201);
      reviewIds.push(review.id);
    }
    return reviewIds;
  }

  it("상담원이 신고된 리뷰를 가리면 평점에서 빠지고, 그대로 두면 처리함으로 가며, 되살릴 수 있다", async () => {
    const { app } = createTestApp();
    const [hideId, keepId] = await reportedReview(app);
    if (hideId === undefined || keepId === undefined) throw new Error("리뷰가 없습니다");
    const agent = await loginAs(app, ACCOUNT.agent);

    const pending = ReviewReportQueueResponseSchema.parse((await agent.get(ROUTES.adminReviewReports).expect(200)).body);
    expect(pending.counts).toEqual({ pending: 2, done: 0 });
    expect(pending.rows.map((row) => [row.review.id, row.review.authorName, row.reports.count, row.reports.reasons])).toEqual([
      [keepId, "김*늘", 1, [{ reason: "abuse", count: 1 }]],
      [hideId, "김*늘", 1, [{ reason: "abuse", count: 1 }]],
    ]);
    expect(pending.rows[0]?.product).toMatchObject({ name: "제주 감귤 3kg", rating: 3, reviewCount: 2 });

    const hidden = ReviewVisibilityResponseSchema.parse((await agent.post(buildPath(ROUTES.adminReviewHide, { reviewId: hideId })).expect(200)).body);
    expect(hidden.rating).toMatchObject({ average: 5, count: 1 });
    const kept = KeepReviewResponseSchema.parse((await agent.post(buildPath(ROUTES.adminReviewKeep, { reviewId: keepId })).expect(200)).body);
    expect(kept.closed).toBe(1);
    expect(KeepReviewResponseSchema.parse((await agent.post(buildPath(ROUTES.adminReviewKeep, { reviewId: keepId })).expect(200)).body).closed).toBe(0);

    const done = ReviewReportQueueResponseSchema.parse((await agent.get(ROUTES.adminReviewReports).query({ state: "done" }).expect(200)).body);
    expect(done.counts).toEqual({ pending: 0, done: 2 });
    expect(done.rows.map((row) => [row.review.id, row.review.status, row.resolution?.outcome, row.resolution?.byName])).toEqual(
      expect.arrayContaining([
        [hideId, "hidden", "hidden", "박서윤"],
        [keepId, "visible", "kept", "박서윤"],
      ]),
    );

    const restored = ReviewVisibilityResponseSchema.parse((await agent.post(buildPath(ROUTES.adminReviewUnhide, { reviewId: hideId })).expect(200)).body);
    expect(restored.rating).toMatchObject({ average: 3, count: 2 });
    const summary = SupportSummaryResponseSchema.parse((await agent.get(ROUTES.supportSummary).expect(200)).body);
    expect(summary.pendingReviewReports).toBe(0);
  });
});

describe("문의 사진 첨부", () => {
  /** 가장 작은 PNG 파일(1x1 픽셀) */
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==", "base64");

  async function uploadPhoto(customer: Agent): Promise<number> {
    const response = await customer.post(ROUTES.myInquiryPhotos).set("Content-Type", "image/png").send(PNG).expect(201);
    return InquiryPhotoUploadResponseSchema.parse(response.body).photo.id;
  }

  function askWith(customer: Agent, photoIds: number[], key: string = crypto.randomUUID()) {
    return customer.post(ROUTES.myInquiries).send({
      idempotencyKey: key,
      category: "return_refund",
      orderId: null,
      title: "감귤 한 상자가 눌려서 왔어요",
      body: "두 상자 중 한 상자만 눌려서 왔어요. 사진 같이 올려요.",
      photoIds,
    });
  }

  it("문의에 붙인 사진은 고객 내 문의와 상담원 문의 상세에 보이고, 파일은 올린 고객과 상담원 · 운영자만 받는다", async () => {
    const { app } = createTestApp();
    const customer = await loginAs(app, ACCOUNT.customerA);
    const [first, second] = [await uploadPhoto(customer), await uploadPhoto(customer)];
    const pendingUrl = buildPath(ROUTES.inquiryPhoto, { photoId: first });
    const agent = await loginAs(app, ACCOUNT.agent);

    // 문의에 붙기 전 사진은 올린 고객만 받는다
    await customer.get(pendingUrl).expect(200);
    await agent.get(pendingUrl).expect(404);

    const { inquiry } = MyInquiryResponseSchema.parse((await askWith(customer, [second, first]).expect(201)).body);
    const photos = [second, first].map((id) => ({ id, url: `/api/inquiry-photos/${String(id)}` }));
    expect(inquiry.photos).toEqual(photos);
    expect(MyInquiriesResponseSchema.parse((await customer.get(ROUTES.myInquiries).expect(200)).body).inquiries[0]?.photos).toEqual(photos);
    const detail = InquiryDetailResponseSchema.parse((await agent.get(buildPath(ROUTES.supportInquiry, { inquiryId: inquiry.id })).expect(200)).body);
    expect(detail.inquiry.photos).toEqual(photos);

    const admin = await loginAs(app, ACCOUNT.admin);
    for (const viewer of [customer, agent, admin]) {
      const file = await viewer.get(pendingUrl).expect(200);
      expect(file.headers["content-type"]).toBe("image/png");
      // 로그아웃 · 다른 로그인에 브라우저 캐시가 권한 검사를 건너뛰지 않게 한다
      expect(file.headers["cache-control"]).toBe("no-store");
      expect(Buffer.from(file.body as Buffer).equals(PNG)).toBe(true);
    }
    await (await loginAs(app, ACCOUNT.customerB)).get(pendingUrl).expect(404);
    await request(app).get(pendingUrl).expect(401);
    await agent.post(ROUTES.myInquiryPhotos).set("Content-Type", "image/png").send(PNG).expect(403);
  });

  it("사진은 3장까지, 내가 올린 사진만 붙고, 이미지가 아닌 파일은 거부한다", async () => {
    const { app, db } = createTestApp();
    const a = await loginAs(app, ACCOUNT.customerA);
    const b = await loginAs(app, ACCOUNT.customerB);
    const mine = [await uploadPhoto(a), await uploadPhoto(a), await uploadPhoto(a)];

    expect((await askWith(a, [...mine, mine[0] ?? 0])).status).toBe(400);
    expect((await askWith(a, [mine[0] ?? 0, mine[0] ?? 0])).status).toBe(400);
    // 남의 사진을 붙이면 404이고 문의도 남지 않는다
    await askWith(b, [mine[0] ?? 0]).expect(404);
    expect(db.prepare("SELECT COUNT(*) AS n FROM support_inquiries").get()).toEqual({ n: 0 });

    for (const rejected of [
      await a.post(ROUTES.myInquiryPhotos).set("Content-Type", "image/png").send(Buffer.from("not an image at all")),
      await a.post(ROUTES.myInquiryPhotos).set("Content-Type", "application/json").send({ photo: "x" }),
    ]) {
      expect(rejected.status).toBeGreaterThanOrEqual(400);
    }
  });

  it("마지막 사진을 빼고 다른 사진으로 바꿔도 남은 사진은 그대로 붙고, 빼지 않은 사진은 지워지지 않는다", async () => {
    const { app, db } = createTestApp();
    const customer = await loginAs(app, ACCOUNT.customerA);
    const [first, second, third] = [await uploadPhoto(customer), await uploadPhoto(customer), await uploadPhoto(customer)];
    // 쓰기 창에서 세 번째 사진을 빼면 서버에서도 지워지고, 다른 사진으로 바꿀 수 있다
    await customer.delete(buildPath(ROUTES.inquiryPhoto, { photoId: third })).expect(204);
    await customer.get(buildPath(ROUTES.inquiryPhoto, { photoId: third })).expect(404);
    const replacement = await uploadPhoto(customer);
    const { inquiry } = MyInquiryResponseSchema.parse((await askWith(customer, [first, second, replacement]).expect(201)).body);
    expect(inquiry.photos.map((photo) => photo.id)).toEqual([first, second, replacement]);

    // 붙은 사진과 남의 사진은 지울 수 없다
    await customer.delete(buildPath(ROUTES.inquiryPhoto, { photoId: first })).expect(404);
    const other = await uploadPhoto(customer);
    await (await loginAs(app, ACCOUNT.customerB)).delete(buildPath(ROUTES.inquiryPhoto, { photoId: other })).expect(404);
    expect(db.prepare("SELECT COUNT(*) AS n FROM support_inquiry_photos").get()).toEqual({ n: 4 });
  });

  it("붙기 전 사진이 9장이면 새 사진을 받지 않고, 한 시간이 지난 쓰다 만 사진은 지운다", async () => {
    const { app, db } = createTestApp();
    const customer = await loginAs(app, ACCOUNT.customerA);
    for (let i = 0; i < 9; i += 1) await uploadPhoto(customer);
    const full = await customer.post(ROUTES.myInquiryPhotos).set("Content-Type", "image/png").send(PNG).expect(400);
    expect(ApiErrorResponseSchema.parse(full.body).error.code).toBe("VALIDATION_FAILED");
    expect(db.prepare("SELECT COUNT(*) AS n FROM support_inquiry_photos").get()).toEqual({ n: 9 });

    db.prepare("UPDATE support_inquiry_photos SET created_at = '2000-01-01T00:00:00.000Z' WHERE id <= 4").run();
    await uploadPhoto(customer);
    expect(db.prepare("SELECT COUNT(*) AS n FROM support_inquiry_photos").get()).toEqual({ n: 6 });
  });

  it("같은 키로 같은 사진을 다시 보내면 처음 문의를 돌려주고, 사진이 다르면 409다", async () => {
    const { app, db } = createTestApp();
    const customer = await loginAs(app, ACCOUNT.customerA);
    const photo = await uploadPhoto(customer);
    const key = crypto.randomUUID();
    const first = MyInquiryResponseSchema.parse((await askWith(customer, [photo], key).expect(201)).body);
    const again = MyInquiryResponseSchema.parse((await askWith(customer, [photo], key).expect(200)).body);
    expect(again.inquiry.id).toBe(first.inquiry.id);
    const response = await askWith(customer, [], key).expect(409);
    expect(ApiErrorResponseSchema.parse(response.body).error.code).toBe("IDEMPOTENCY_KEY_REUSED");
    expect(db.prepare("SELECT COUNT(*) AS n FROM support_inquiries").get()).toEqual({ n: 1 });
  });
});
