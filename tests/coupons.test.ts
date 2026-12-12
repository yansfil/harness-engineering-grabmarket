import { describe, expect, it } from "vitest";
import { ACCOUNT, createTestApp, loginAs, orderBody, PRODUCT, type TestApp } from "./support/test-app.ts";

const COUPON = { name: "테스트 쿠폰", code: "TEST5000", minOrderAmount: 0, endsAt: "2026-12-31", issueLimit: 10 };

/** 발급 검사가 생기기 전에 들어간 쿠폰처럼, 검사를 거치지 않고 DB에 바로 넣는다. */
function insertCoupon(db: TestApp["db"], code: string, discountAmount: number): void {
  db.prepare(
    "INSERT INTO coupons (code, name, discount_amount, min_order_amount, starts_at, ends_at, issue_limit, issued_count, used_count, created_by, created_at) VALUES (?, ?, ?, 0, ?, ?, 10, 0, 0, 1, ?)",
  ).run(code, "불량 쿠폰", discountAmount, "2026-11-01T00:00:00.000Z", "2026-12-31T00:00:00.000Z", "2026-11-01T00:00:00.000Z");
}

describe("쿠폰 할인 금액", () => {
  it("관리자가 0원 이하 할인 쿠폰을 발급하려 하면 할인 금액 칸의 이유와 함께 거절한다", async () => {
    const { app } = createTestApp();
    const admin = await loginAs(app, ACCOUNT.admin);

    const response = await admin.post("/api/admin/coupons").send({ ...COUPON, discountAmount: -5000 }).expect(400);

    expect((response.body as { error: { fieldErrors: Record<string, string[]> } }).error.fieldErrors).toHaveProperty("discountAmount");
    await admin.post("/api/admin/coupons").send({ ...COUPON, discountAmount: 0 }).expect(400);
  });

  it("주문 금액보다 큰 할인 쿠폰을 써도 할인은 상품 합계까지만이라 결제 금액이 배송비 아래로 내려가지 않는다", async () => {
    const { app } = createTestApp();
    const admin = await loginAs(app, ACCOUNT.admin);
    const customer = await loginAs(app, ACCOUNT.customerA);
    await admin.post("/api/admin/coupons").send({ ...COUPON, discountAmount: 50_000 }).expect(201);

    const response = await customer.post("/api/checkout").send({ ...orderBody([{ productId: PRODUCT.socks, quantity: 1 }]), couponCode: COUPON.code }).expect(201);

    const payment = (response.body as { payment: { couponDiscount: number; paidAmount: number } }).payment;
    expect(payment.couponDiscount).toBe(5_000);
    expect(payment.paidAmount).toBe(3_000);
  });

  it.each([-5000, 0])("이미 들어가 있는 할인 금액 %i원 쿠폰은 주문서 계산에서 이유와 함께 거절하고 결제 금액을 늘리지 않는다", async (discountAmount) => {
    const { app, db } = createTestApp();
    insertCoupon(db, "BADCOUPON", discountAmount);
    const customer = await loginAs(app, ACCOUNT.customerA);

    const response = await customer.post("/api/checkout/quote").send({ items: [{ productId: PRODUCT.socks, quantity: 1 }], couponCode: "BADCOUPON" }).expect(200);

    const quote = response.body as { couponProblem: { code: string } | null; coupon: unknown; couponDiscount: number; paidAmount: number };
    expect(quote.couponProblem?.code).toBe("COUPON_INVALID_AMOUNT");
    expect(quote.coupon).toBeNull();
    expect(quote.couponDiscount).toBe(0);
    expect(quote.paidAmount).toBe(8_000);
  });

  it.each([-5000, 0])("이미 들어가 있는 할인 금액 %i원 쿠폰으로는 결제할 수 없고 주문과 쿠폰 사용 기록도 남지 않는다", async (discountAmount) => {
    const { app, db } = createTestApp();
    insertCoupon(db, "BADCOUPON", discountAmount);
    const customer = await loginAs(app, ACCOUNT.customerA);

    const response = await customer.post("/api/checkout").send({ ...orderBody([{ productId: PRODUCT.socks, quantity: 1 }]), couponCode: "BADCOUPON" }).expect(409);

    expect((response.body as { error: { code: string } }).error.code).toBe("COUPON_INVALID_AMOUNT");
    expect((db.prepare("SELECT COUNT(*) AS n FROM orders").get() as { n: number }).n).toBe(0);
    expect((db.prepare("SELECT COUNT(*) AS n FROM coupon_redemptions").get() as { n: number }).n).toBe(0);
  });
});
