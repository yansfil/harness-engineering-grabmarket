import { ApiErrorResponseSchema, MyOrderListResponseSchema, OrderResponseSchema, ROUTES, buildPath } from "@grabmarket/contracts";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { ACCOUNT, createTestApp, loginAs, orderBody, PRODUCT } from "./support/test-app.ts";

type Client = Awaited<ReturnType<typeof loginAs>>;

async function place(customer: Client): Promise<number> {
  const response = await customer.post(ROUTES.orders).send(orderBody([{ productId: PRODUCT.socks, quantity: 1 }])).expect(201);
  return OrderResponseSchema.parse(response.body).order.id;
}

async function listIds(customer: Client, query: string): Promise<number[]> {
  const response = await customer.get(`${ROUTES.orders}${query}`).expect(200);
  return MyOrderListResponseSchema.parse(response.body).orders.map((order) => order.id);
}

describe("내 주문 상태 필터", () => {
  it("고른 상태의 내 주문만 나오고, 조건이 없으면 전부 나온다", async () => {
    const { app } = createTestApp();
    const customerA = await loginAs(app, ACCOUNT.customerA);
    const customerB = await loginAs(app, ACCOUNT.customerB);
    const admin = await loginAs(app, ACCOUNT.admin);
    const paid = await place(customerA);
    const preparing = await place(customerA);
    const cancelled = await place(customerA);
    const others = await place(customerB);
    await admin.post(buildPath(ROUTES.adminOrderStatus, { orderId: preparing })).send({ status: "preparing" }).expect(200);
    await customerA.post(buildPath(ROUTES.orderCancel, { orderId: cancelled })).send({}).expect(200);

    expect(await listIds(customerA, "?status=paid")).toEqual([paid]);
    expect(await listIds(customerA, "?status=preparing")).toEqual([preparing]);
    expect(await listIds(customerA, "?status=cancelled")).toEqual([cancelled]);
    expect(await listIds(customerA, "?status=delivered")).toEqual([]);
    expect((await listIds(customerA, "")).sort()).toEqual([paid, preparing, cancelled].sort());
    expect(await listIds(customerB, "?status=paid")).toEqual([others]);
    expect(await listIds(customerB, "?status=paid&customerId=2")).toEqual([others]);
  });

  it("정해진 상태가 아닌 값은 400으로 거절한다", async () => {
    const { app } = createTestApp();
    const customer = await loginAs(app, ACCOUNT.customerA);

    for (const query of ["?status=refunded", "?status=", "?status=PAID", "?status=paid&status=cancelled", "?status=paid'%20OR%201=1--"]) {
      const response = await customer.get(`${ROUTES.orders}${query}`).expect(400);
      expect(ApiErrorResponseSchema.parse(response.body).error.code).toBe("VALIDATION_FAILED");
    }
    await request(app).get(`${ROUTES.orders}?status=paid`).expect(401);
  });
});
