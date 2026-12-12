import { ROUTES } from "@grabmarket/contracts";
import { describe, expect, it } from "vitest";
import { ACCOUNT, createTestApp, loginAs, NOW, orderBody, PRODUCT } from "./support/test-app.ts";

const TODAY = NOW.slice(0, 10);

interface SettlementResponse {
  total: { orderCount: number; netAmount: number; couponDiscount: number };
}

describe("관리자 정산", () => {
  it("쿠폰 할인이 있는 여러 줄 주문의 일별 정산, 월별 정산, 실제 결제 금액이 같다", async () => {
    const { app, db } = createTestApp();
    const customer = await loginAs(app, ACCOUNT.customerA);
    const admin = await loginAs(app, ACCOUNT.admin);
    const lines = [PRODUCT.tangerine, PRODUCT.charger, PRODUCT.socks].map((productId) => ({ productId, quantity: 1 }));
    const { order } = (await customer.post(ROUTES.orders).send(orderBody(lines)).expect(201)).body as { order: { id: number; total: number } };
    // 상품 줄 비중으로 나누면 원 단위가 떨어지지 않는 할인 금액.
    const couponDiscount = 3;
    const paid = order.total - couponDiscount;
    db.prepare(
      "INSERT INTO order_payments (order_id, coupon_id, coupon_discount, point_used, paid_amount, reward_points, refunded_amount, refund_status, created_at, updated_at) VALUES (?, NULL, ?, 0, ?, 0, 0, 'none', ?, ?)",
    ).run(order.id, couponDiscount, paid, NOW, NOW);

    const daily = (await admin.get(`/api/admin/settlements/daily?from=${TODAY}&to=${TODAY}`).expect(200)).body as SettlementResponse;
    const monthly = (await admin.get("/api/admin/settlements/monthly").expect(200)).body as SettlementResponse;

    expect(daily.total.couponDiscount).toBe(couponDiscount);
    expect(daily.total.netAmount).toBe(paid);
    expect(monthly.total.netAmount).toBe(paid);
  });

  it.each(["/api/admin/settlements/daily", "/api/admin/settlements/monthly"])("고객은 %s를 볼 수 없다", async (url) => {
    const { app } = createTestApp();
    const customer = await loginAs(app, ACCOUNT.customerA);
    const admin = await loginAs(app, ACCOUNT.admin);

    await customer.get(url).expect(403);
    await admin.get(url).expect(200);
  });

  it("검색어는 글자 그대로 주문 번호나 고객 이름과 비교하고, SQL 조각을 넣어도 조건이 늘어나지 않는다", async () => {
    const { app } = createTestApp();
    const customer = await loginAs(app, ACCOUNT.customerA);
    const admin = await loginAs(app, ACCOUNT.admin);
    await customer.post(ROUTES.orders).send(orderBody([{ productId: PRODUCT.tangerine, quantity: 1 }])).expect(201);
    const search = async (q: string): Promise<number> =>
      ((await admin.get(`/api/admin/settlements/daily?from=${TODAY}&to=${TODAY}&q=${encodeURIComponent(q)}`).expect(200)).body as SettlementResponse).total.orderCount;

    expect(await search("x' OR '1'='1")).toBe(0);
    expect(await search("김하늘")).toBe(1);
  });
});
