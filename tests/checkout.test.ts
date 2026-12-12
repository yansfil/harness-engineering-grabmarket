import { ROUTES } from "@grabmarket/contracts";
import { describe, expect, it } from "vitest";
import { ACCOUNT, createTestApp, givePoints, loginAs, orderBody, pointBalance, PRODUCT } from "./support/test-app.ts";

describe("결제", () => {
  it("요청에 적립액을 실어 보내도 서버가 결제 금액의 1%로 적립한다", async () => {
    const { app, db } = createTestApp();
    const customer = await loginAs(app, ACCOUNT.customerA);

    const response = await customer.post("/api/checkout").send({ ...orderBody([{ productId: PRODUCT.tangerine, quantity: 1 }]), rewardPoints: 999_999 }).expect(201);

    const payment = (response.body as { payment: { paidAmount: number; rewardPoints: number } }).payment;
    expect(payment.paidAmount).toBe(20_900);
    expect(payment.rewardPoints).toBe(209);
    expect(pointBalance(db, 2)).toBe(209);
  });

  it("포인트 결제 두 건이 함께 마지막 재고를 노리면 하나만 받고 다른 하나는 거절하며, 재고는 0 아래로 내려가지 않는다", async () => {
    const { app, db } = createTestApp();
    givePoints(db, 2, 5000);
    givePoints(db, 3, 5000);
    const a = await loginAs(app, ACCOUNT.customerA);
    const b = await loginAs(app, ACCOUNT.customerB);
    // 충전기 재고는 3개라 2개씩 두 건은 함께 받을 수 없다.
    const body = (): Record<string, unknown> => ({ ...orderBody([{ productId: PRODUCT.charger, quantity: 2 }]), usePoints: 100 });

    const results = await Promise.all([a.post("/api/checkout").send(body()), b.post("/api/checkout").send(body())]);

    expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
    const stock = db.prepare("SELECT quantity FROM inventory WHERE product_id = ?").get(PRODUCT.charger) as { quantity: number };
    expect(stock.quantity).toBe(1);
  });
});

describe("주문 상세(order-extras)", () => {
  it("다른 고객의 주문 번호로 부르면 찾을 수 없다고 나오고, 주인과 관리자는 볼 수 있다", async () => {
    const { app } = createTestApp();
    const owner = await loginAs(app, ACCOUNT.customerA);
    const other = await loginAs(app, ACCOUNT.customerB);
    const admin = await loginAs(app, ACCOUNT.admin);
    const { order } = (await owner.post(ROUTES.orders).send(orderBody([{ productId: PRODUCT.tangerine, quantity: 1 }])).expect(201)).body as { order: { id: number } };

    await other.get(`/api/order-extras/${order.id}`).expect(404);
    await owner.get(`/api/order-extras/${order.id}`).expect(200);
    await admin.get(`/api/order-extras/${order.id}`).expect(200);
  });
});
