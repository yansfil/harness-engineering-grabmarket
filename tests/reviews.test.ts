import {
  ApiErrorResponseSchema,
  MyReviewsResponseSchema,
  OrderReviewsResponseSchema,
  OrderResponseSchema,
  ProductReviewsResponseSchema,
  ReportResponseSchema,
  ReviewResponseSchema,
  ReviewVisibilityResponseSchema,
  ROUTES,
  buildPath,
} from "@grabmarket/contracts";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { ACCOUNT, createTestApp, loginAs, orderBody, PRODUCT, type TestApp } from "./support/test-app.ts";

type Agent = Awaited<ReturnType<typeof loginAs>>;

const DAY_MS = 24 * 60 * 60 * 1000;
const BODY = "알이 고르고 새콤달콤해요. 다음에도 시킬게요.";

/** 가장 작은 PNG 파일(1x1 픽셀) */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==", "base64");

interface Fixture extends TestApp {
  admin: Agent;
  a: Agent;
  b: Agent;
}

async function setup(): Promise<Fixture> {
  const test = createTestApp();
  return { ...test, admin: await loginAs(test.app, ACCOUNT.admin), a: await loginAs(test.app, ACCOUNT.customerA), b: await loginAs(test.app, ACCOUNT.customerB) };
}

/** 시계를 days일 앞으로 보낸다. 세션이 끝나므로 모두 새로 로그인한 도구를 돌려준다. */
async function afterDays(fixture: Fixture, days: number): Promise<Fixture> {
  fixture.clock.advance(days * DAY_MS);
  return { ...fixture, admin: await loginAs(fixture.app, ACCOUNT.admin), a: await loginAs(fixture.app, ACCOUNT.customerA), b: await loginAs(fixture.app, ACCOUNT.customerB) };
}

/** 주문하고 배송 완료까지 넘긴다. 첫 상품 줄의 번호를 돌려준다. */
async function deliveredOrder({ admin }: Fixture, customer: Agent, productId: number = PRODUCT.tangerine): Promise<{ orderId: number; orderItemId: number }> {
  const placed = OrderResponseSchema.parse((await customer.post(ROUTES.orders).send(orderBody([{ productId, quantity: 1 }])).expect(201)).body);
  const orderId = placed.order.id;
  for (const status of ["preparing", "shipping", "delivered"]) {
    await admin.post(buildPath(ROUTES.adminOrderStatus, { orderId })).send({ status }).expect(200);
  }
  const { targets } = OrderReviewsResponseSchema.parse((await customer.get(buildPath(ROUTES.orderReviews, { orderId })).expect(200)).body);
  const target = targets[0];
  if (target === undefined) throw new Error("주문 줄이 없습니다");
  return { orderId, orderItemId: target.orderItemId };
}

function write(customer: Agent, orderItemId: number, rating: number, extra: { photoIds?: number[]; body?: string } = {}) {
  return customer.post(ROUTES.reviews).send({ orderItemId, rating, body: extra.body ?? BODY, photoIds: extra.photoIds ?? [] });
}

/** 201로 만들어진 리뷰를 돌려준다. */
async function writeOk(customer: Agent, orderItemId: number, rating: number, extra: { photoIds?: number[]; body?: string } = {}) {
  const response = await write(customer, orderItemId, rating, extra);
  expect(response.status).toBe(201);
  return ReviewResponseSchema.parse(response.body).review;
}

async function uploadPhoto(customer: Agent): Promise<number> {
  const response = await customer.post(ROUTES.reviewPhotos).set("Content-Type", "image/png").send(PNG).expect(201);
  return (response.body as { photo: { id: number } }).photo.id;
}

async function productReviews(agent: Agent, productId: number, query: Record<string, string> = {}) {
  const response = await agent.get(buildPath(ROUTES.productReviews, { productId })).query(query).expect(200);
  return ProductReviewsResponseSchema.parse(response.body);
}

function errorCode(body: unknown): string {
  return ApiErrorResponseSchema.parse(body).error.code;
}

describe("리뷰 쓰기 조건", () => {
  it("배송 완료한 내 주문 줄에만 쓸 수 있고, 배송 전에는 거절한다", async () => {
    const fixture = await setup();
    const { a, admin } = fixture;
    const placed = OrderResponseSchema.parse((await a.post(ROUTES.orders).send(orderBody([{ productId: PRODUCT.tangerine, quantity: 1 }])).expect(201)).body);
    const orderId = placed.order.id;
    const targetOf = async () => OrderReviewsResponseSchema.parse((await a.get(buildPath(ROUTES.orderReviews, { orderId })).expect(200)).body).targets[0];

    for (const status of ["paid", "preparing", "shipping"]) {
      if (status !== "paid") await admin.post(buildPath(ROUTES.adminOrderStatus, { orderId })).send({ status }).expect(200);
      const target = await targetOf();
      expect(target).toMatchObject({ state: "pending", deliveredAt: null });
      const rejected = await write(a, target?.orderItemId ?? 0, 5);
      expect(rejected.status, status).toBe(409);
      expect(errorCode(rejected.body)).toBe("REVIEW_NOT_WRITABLE");
    }

    await admin.post(buildPath(ROUTES.adminOrderStatus, { orderId })).send({ status: "delivered" }).expect(200);
    const target = await targetOf();
    expect(target?.state).toBe("writable");
    const created = await writeOk(a, target?.orderItemId ?? 0, 5);
    expect(created).toMatchObject({ status: "visible", rating: 5, body: BODY, authorName: "김*늘", mine: true, productName: "제주 감귤 3kg", quantity: 1 });
  });

  it("남의 주문 줄, 관리자, 로그인하지 않은 요청은 거절한다", async () => {
    const fixture = await setup();
    const { a, b, admin, app } = fixture;
    const { orderItemId } = await deliveredOrder(fixture, a);

    expect((await write(b, orderItemId, 5)).status).toBe(404);
    expect((await write(admin, orderItemId, 5)).status).toBe(403);
    const anonymous = await request(app).post(ROUTES.reviews).send({ orderItemId, rating: 5, body: BODY });
    expect(anonymous.status).toBe(401);
    expect((await productReviews(a, PRODUCT.tangerine)).summary.count).toBe(0);
  });

  it("주문 줄당 하나다: 같은 내용을 다시 보내면 처음 리뷰, 다른 내용이면 거절한다", async () => {
    const fixture = await setup();
    const { a } = fixture;
    const { orderItemId } = await deliveredOrder(fixture, a);

    const first = { review: await writeOk(a, orderItemId, 4) };
    const again = await write(a, orderItemId, 4);
    expect(again.status).toBe(200);
    expect(ReviewResponseSchema.parse(again.body).review.id).toBe(first.review.id);

    const different = await write(a, orderItemId, 1);
    expect(different.status).toBe(409);
    expect(errorCode(different.body)).toBe("REVIEW_ALREADY_WRITTEN");
    expect((await productReviews(a, PRODUCT.tangerine)).summary).toMatchObject({ count: 1, average: 4 });
  });

  it("배송 완료 후 30일이 지나면 쓸 수 없고, 별점과 본문 길이를 검사한다", async () => {
    const fixture = await setup();
    const { a } = fixture;
    const { orderItemId } = await deliveredOrder(fixture, a);

    expect((await write(a, orderItemId, 0)).status).toBe(400);
    expect((await write(a, orderItemId, 6)).status).toBe(400);
    expect((await write(a, orderItemId, 5, { body: "별로예요" })).status).toBe(400);

    const { a: later } = await afterDays(fixture, 31);
    const late = await write(later, orderItemId, 5);
    expect(late.status).toBe(409);
    expect(errorCode(late.body)).toBe("REVIEW_NOT_WRITABLE");
    expect(MyReviewsResponseSchema.parse((await later.get(ROUTES.myReviews).expect(200)).body).writable).toEqual([]);
  });
});

describe("평점 다시 계산", () => {
  it("리뷰 작성, 숨김, 되살림, 삭제를 따라 평균과 개수가 바뀐다", async () => {
    const fixture = await setup();
    const { a, b, admin } = fixture;
    const first = await deliveredOrder(fixture, a);
    const second = await deliveredOrder(fixture, a);
    const third = await deliveredOrder(fixture, b);
    expect((await productReviews(a, PRODUCT.tangerine)).summary).toMatchObject({ average: null, count: 0 });

    const five = await writeOk(a, first.orderItemId, 5);
    const four = await writeOk(a, second.orderItemId, 4);
    const two = await writeOk(b, third.orderItemId, 2);
    expect((await productReviews(b, PRODUCT.tangerine)).summary).toEqual({ average: 3.7, count: 3, photoCount: 0, distribution: [1, 1, 0, 1, 0] });

    const hidden = ReviewVisibilityResponseSchema.parse((await admin.post(buildPath(ROUTES.adminReviewHide, { reviewId: two.id })).expect(200)).body);
    expect(hidden).toMatchObject({ reviewId: two.id, productId: PRODUCT.tangerine, status: "hidden", rating: { average: 4.5, count: 2 } });
    expect((await productReviews(b, PRODUCT.tangerine)).summary).toMatchObject({ average: 4.5, count: 2, distribution: [1, 1, 0, 0, 0] });
    await admin.post(buildPath(ROUTES.adminReviewHide, { reviewId: two.id })).expect(200);
    expect((await productReviews(b, PRODUCT.tangerine)).summary.count).toBe(2);

    const restored = ReviewVisibilityResponseSchema.parse((await admin.post(buildPath(ROUTES.adminReviewUnhide, { reviewId: two.id })).expect(200)).body);
    expect(restored.rating).toMatchObject({ average: 3.7, count: 3 });

    await a.delete(buildPath(ROUTES.review, { reviewId: five.id })).expect(204);
    expect((await productReviews(b, PRODUCT.tangerine)).summary).toMatchObject({ average: 3, count: 2, distribution: [0, 1, 0, 1, 0] });
    await b.delete(buildPath(ROUTES.review, { reviewId: two.id })).expect(204);
    await a.delete(buildPath(ROUTES.review, { reviewId: four.id })).expect(204);
    expect((await productReviews(b, PRODUCT.tangerine)).summary).toMatchObject({ average: null, count: 0 });
  });

  it("다른 상품의 평점은 섞이지 않는다", async () => {
    const fixture = await setup();
    const { a } = fixture;
    const tangerine = await deliveredOrder(fixture, a, PRODUCT.tangerine);
    const socks = await deliveredOrder(fixture, a, PRODUCT.socks);
    await write(a, tangerine.orderItemId, 5);
    await write(a, socks.orderItemId, 1);

    expect((await productReviews(a, PRODUCT.tangerine)).summary).toMatchObject({ average: 5, count: 1 });
    expect((await productReviews(a, PRODUCT.socks)).summary).toMatchObject({ average: 1, count: 1 });
    await a.get(buildPath(ROUTES.productReviews, { productId: 999 })).expect(404);
  });
});

describe("신고, 숨김, 삭제 권한", () => {
  it("신고는 다른 사람의 리뷰에만, 사람당 한 번이고 신고만으로는 숨겨지지 않는다", async () => {
    const fixture = await setup();
    const { a, b, admin } = fixture;
    const { orderItemId } = await deliveredOrder(fixture, a);
    const review = await writeOk(a, orderItemId, 5);
    const path = buildPath(ROUTES.reviewReports, { reviewId: review.id });

    expect((await a.post(path).send({ reason: "spam" })).status).toBe(403);
    expect((await admin.post(path).send({ reason: "spam" })).status).toBe(403);
    expect((await b.post(path).send({ reason: "other-reason" })).status).toBe(400);
    const reported = ReportResponseSchema.parse((await b.post(path).send({ reason: "abuse", detail: "욕설이 있어요" }).expect(201)).body);
    const again = ReportResponseSchema.parse((await b.post(path).send({ reason: "spam" }).expect(200)).body);
    expect(again.report.id).toBe(reported.report.id);
    expect(again.report.reason).toBe("abuse");

    const seen = await productReviews(b, PRODUCT.tangerine);
    expect(seen.summary.count).toBe(1);
    expect(seen.reviews[0]).toMatchObject({ status: "visible", reportedByMe: true });
    expect((await productReviews(a, PRODUCT.tangerine)).reviews[0]).toMatchObject({ mine: true, reportedByMe: false });
  });

  it("숨기기는 관리자만 하고, 숨긴 리뷰는 자리만 남고 본문과 사진이 나가지 않는다", async () => {
    const fixture = await setup();
    const { a, b, admin, app } = fixture;
    const { orderItemId } = await deliveredOrder(fixture, a);
    const photoId = await uploadPhoto(a);
    const review = await writeOk(a, orderItemId, 3, { photoIds: [photoId] });
    const hidePath = buildPath(ROUTES.adminReviewHide, { reviewId: review.id });

    await a.post(hidePath).expect(403);
    await b.post(hidePath).expect(403);
    await admin.post(buildPath(ROUTES.adminReviewHide, { reviewId: 999 })).expect(404);
    await admin.post(hidePath).expect(200);

    const listed = await productReviews(b, PRODUCT.tangerine);
    expect(listed.summary.count).toBe(0);
    expect(listed.reviews).toHaveLength(1);
    expect(listed.reviews[0]).toEqual({
      status: "hidden",
      id: review.id,
      productId: PRODUCT.tangerine,
      authorName: "김*늘",
      createdAt: review.createdAt,
      productName: "제주 감귤 3kg",
      quantity: 1,
      orderNumber: review.orderNumber,
      mine: false,
    });
    await request(app).get(buildPath(ROUTES.reviewPhoto, { photoId })).expect(404);
    await b.post(buildPath(ROUTES.reviewReports, { reviewId: review.id })).send({ reason: "spam" }).expect(404);
    const asStaff = await admin.get(buildPath(ROUTES.reviewPhoto, { photoId })).expect(200);
    expect(asStaff.headers["content-type"]).toBe("image/png");
  });

  it("삭제는 작성자 본인만 하고, 지우면 사진과 신고도 함께 사라진다", async () => {
    const fixture = await setup();
    const { a, b, admin, app, db } = fixture;
    const { orderItemId } = await deliveredOrder(fixture, a);
    const photoId = await uploadPhoto(a);
    const review = await writeOk(a, orderItemId, 5, { photoIds: [photoId] });
    await b.post(buildPath(ROUTES.reviewReports, { reviewId: review.id })).send({ reason: "spam" }).expect(201);
    const path = buildPath(ROUTES.review, { reviewId: review.id });

    await b.delete(path).expect(403);
    await admin.delete(path).expect(403);
    await request(app).delete(path).expect(401);
    await a.delete(path).expect(204);
    await a.delete(path).expect(404);

    const left = (table: string): number => (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
    expect([left("reviews"), left("review_photos"), left("review_reports")]).toEqual([0, 0, 0]);
    expect(MyReviewsResponseSchema.parse((await a.get(ROUTES.myReviews).expect(200)).body).writable).toHaveLength(1);
  });

  it("운영자가 가린 리뷰는 작성자도 지울 수 없어서, 지우고 다시 써서 숨김을 푸는 길이 없다", async () => {
    const fixture = await setup();
    const { a, admin, db } = fixture;
    const { orderItemId } = await deliveredOrder(fixture, a);
    const review = await writeOk(a, orderItemId, 1, { body: "별로예요. 다시는 안 살 것 같아요." });
    await admin.post(buildPath(ROUTES.adminReviewHide, { reviewId: review.id })).expect(200);
    const path = buildPath(ROUTES.review, { reviewId: review.id });

    await a.delete(path).expect(403);
    await a.post(ROUTES.reviews).send({ orderItemId, rating: 5, body: "다시 쓴 좋은 리뷰입니다.", photoIds: [] }).expect(409);
    const status = (): unknown => (db.prepare("SELECT status FROM reviews WHERE id = ?").get(review.id) as { status: string } | undefined)?.status;
    expect(status()).toBe("hidden");

    await admin.post(buildPath(ROUTES.adminReviewUnhide, { reviewId: review.id })).expect(200);
    await a.delete(path).expect(204);
  });
});

describe("목록과 내 리뷰", () => {
  it("정렬, 사진 리뷰만, 더 보기를 지원하고 숨긴 리뷰는 점수순에서 맨 뒤다", async () => {
    const fixture = await setup();
    const { a, b, admin, clock } = fixture;
    const orders = [await deliveredOrder(fixture, a), await deliveredOrder(fixture, a), await deliveredOrder(fixture, b), await deliveredOrder(fixture, b)];
    const ratings = [3, 5, 4, 1];
    const ids: number[] = [];
    for (const [index, order] of orders.entries()) {
      clock.advance(1000);
      const customer = index < 2 ? a : b;
      const photoIds = index === 1 ? [await uploadPhoto(customer)] : [];
      ids.push((await writeOk(customer, order.orderItemId, ratings[index] ?? 5, { photoIds })).id);
    }
    await admin.post(buildPath(ROUTES.adminReviewHide, { reviewId: ids[2] ?? 0 })).expect(200);

    const order = async (query: Record<string, string>) => (await productReviews(a, PRODUCT.tangerine, query)).reviews.map((review) => review.id);
    expect(await order({})).toEqual([ids[3], ids[2], ids[1], ids[0]]);
    expect(await order({ sort: "rating_desc" })).toEqual([ids[1], ids[0], ids[3], ids[2]]);
    expect(await order({ sort: "rating_asc" })).toEqual([ids[3], ids[0], ids[1], ids[2]]);
    const photoOnly = await productReviews(a, PRODUCT.tangerine, { photoOnly: "true" });
    expect(photoOnly.reviews.map((review) => review.id)).toEqual([ids[1]]);
    expect(photoOnly.summary.photoCount).toBe(1);

    const page = await productReviews(a, PRODUCT.tangerine, { limit: "3", offset: "3" });
    expect(page.total).toBe(4);
    expect(page.reviews.map((review) => review.id)).toEqual([ids[0]]);
  });

  it("내 리뷰는 쓸 수 있는 줄(마감 빠른 순)과 쓴 리뷰(숨긴 것 포함)를 나눠 보여 준다", async () => {
    const fixture = await setup();
    const first = await deliveredOrder(fixture, fixture.a);
    const { a, b, admin } = await afterDays(fixture, 2);
    const second = await deliveredOrder({ ...fixture, admin }, a, PRODUCT.socks);
    await deliveredOrder({ ...fixture, admin }, b);
    const pendingOrder = OrderResponseSchema.parse((await a.post(ROUTES.orders).send(orderBody([{ productId: PRODUCT.charger, quantity: 1 }])).expect(201)).body);

    const before = MyReviewsResponseSchema.parse((await a.get(ROUTES.myReviews).expect(200)).body);
    expect(before.writable.map((target) => target.orderItemId)).toEqual([first.orderItemId, second.orderItemId]);
    expect(before.writable[0]?.writableUntil).toBe(new Date(Date.parse(before.writable[0]?.deliveredAt ?? "") + 30 * DAY_MS).toISOString());
    expect(before.written).toEqual([]);

    const review = await writeOk(a, first.orderItemId, 5);
    await admin.post(buildPath(ROUTES.adminReviewHide, { reviewId: review.id })).expect(200);
    const after = MyReviewsResponseSchema.parse((await a.get(ROUTES.myReviews).expect(200)).body);
    expect(after.writable.map((target) => target.orderItemId)).toEqual([second.orderItemId]);
    expect(after.written).toHaveLength(1);
    expect(after.written[0]).toMatchObject({ id: review.id, status: "hidden", mine: true });

    const lines = OrderReviewsResponseSchema.parse((await a.get(buildPath(ROUTES.orderReviews, { orderId: pendingOrder.order.id })).expect(200)).body);
    expect(lines.targets.map((target) => target.state)).toEqual(["pending"]);
    await b.get(buildPath(ROUTES.orderReviews, { orderId: pendingOrder.order.id })).expect(404);
  });
});

describe("리뷰 사진", () => {
  it("올린 사진을 리뷰에 붙이면 목록에 나오고 파일을 볼 수 있다", async () => {
    const fixture = await setup();
    const { a, b } = fixture;
    const { orderItemId } = await deliveredOrder(fixture, a);
    const photoId = await uploadPhoto(a);

    const review = await writeOk(a, orderItemId, 5, { photoIds: [photoId] });
    expect(review).toMatchObject({ photos: [{ id: photoId, url: `/api/review-photos/${photoId}` }] });
    const file = await b.get(`/api/review-photos/${photoId}`).expect(200);
    expect(file.headers["content-type"]).toBe("image/png");
    expect(Buffer.from(file.body as Buffer).equals(PNG)).toBe(true);
  });

  it("이미지가 아닌 파일, 빈 파일, 내용이 이미지가 아닌 파일은 거절한다", async () => {
    const { a } = await setup();
    const rejected = [
      await a.post(ROUTES.reviewPhotos).set("Content-Type", "image/png").send(Buffer.from("not an image at all")),
      await a.post(ROUTES.reviewPhotos).set("Content-Type", "application/json").send({ photo: "x" }),
      await a.post(ROUTES.reviewPhotos).set("Content-Type", "image/png").send(Buffer.alloc(0)),
    ];
    expect(rejected.map((response) => response.status)).toEqual([400, 400, 400]);
    expect(errorCode(rejected[0]?.body)).toBe("VALIDATION_FAILED");
  });

  it("3MB를 넘는 사진은 거절한다", async () => {
    const { a } = await setup();
    const big = Buffer.concat([PNG, Buffer.alloc(3 * 1024 * 1024)]);
    const response = await a.post(ROUTES.reviewPhotos).set("Content-Type", "image/png").send(big);
    expect(response.status).toBe(400);
    expect(errorCode(response.body)).toBe("VALIDATION_FAILED");
  });

  it("남의 사진이나 이미 붙은 사진은 붙일 수 없고, 리뷰에 붙지 않은 사진은 3장까지만 남는다", async () => {
    const fixture = await setup();
    const { a, b } = fixture;
    const first = await deliveredOrder(fixture, a);
    const second = await deliveredOrder(fixture, a);
    const others = await uploadPhoto(b);
    const rejected = await write(a, first.orderItemId, 5, { photoIds: [others] });
    expect(rejected.status).toBe(404);

    const pending = [await uploadPhoto(a), await uploadPhoto(a), await uploadPhoto(a), await uploadPhoto(a)];
    const dropped = await write(a, first.orderItemId, 5, { photoIds: [pending[0] ?? 0] });
    expect(dropped.status).toBe(404);
    const created = await write(a, first.orderItemId, 5, { photoIds: [pending[1] ?? 0, pending[2] ?? 0] });
    expect(created.status).toBe(201);
    const reused = await write(a, second.orderItemId, 5, { photoIds: [pending[1] ?? 0] });
    expect(reused.status).toBe(404);
    expect((await write(a, second.orderItemId, 5, { photoIds: [pending[3] ?? 0] })).status).toBe(201);
    expect((await write(a, second.orderItemId, 5, { photoIds: [1, 1] })).status).toBe(400);
  });
});
