import type { OrderStatus, OrderSummary } from "@grabmarket/contracts";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { installFakeApi } from "../test/fake-api.ts";
import { renderApp } from "../test/render-app.tsx";

const api = installFakeApi();

function order(id: number, status: OrderStatus): OrderSummary {
  return { id, orderNumber: `GM-20261114-000${id}`, status, total: 13_000, itemCount: 1, firstItemName: "양말", firstItemImageUrl: "/images/products/p1.webp", createdAt: "2026-11-14T01:00:00.000Z" };
}

const ORDERS = [order(1, "paid"), order(2, "shipping")];

beforeEach(() => {
  api.on("GET /api/auth/me", () => ({ json: { user: { id: 2, name: "고객", email: "customer1@grabmarket.test", role: "customer", phone: null, address: null } } }));
  api.on("GET /api/orders", ({ url }) => {
    const status = url.searchParams.get("status");
    return { json: { orders: ORDERS.filter((item) => status === null || item.status === status) } };
  });
  api.on("GET /api/me/payments", () => ({ json: { payments: [] } }));
});

const tabs = () => screen.getByRole("navigation", { name: "주문 상태" });

describe("내 주문 상태 필터", () => {
  it("처음에는 전체가 보이고, 상태를 고르면 주소에 남고 그 주문만 보인다", async () => {
    const router = renderApp("/orders");
    expect(await screen.findByText("GM-20261114-0001")).toBeInTheDocument();
    expect(within(tabs()).getAllByRole("link").map((link) => link.textContent)).toEqual(["전체", "결제완료", "배송준비", "배송중", "배송완료", "취소"]);
    expect(within(tabs()).getByRole("link", { name: "전체" })).toHaveAttribute("aria-current", "page");

    await userEvent.click(within(tabs()).getByRole("link", { name: "배송중" }));

    expect(await screen.findByText("배송중 1건")).toBeInTheDocument();
    expect(router.state.location.search).toBe("?status=shipping");
    expect(screen.queryByText("GM-20261114-0001")).not.toBeInTheDocument();
    expect(screen.getByText("GM-20261114-0002")).toBeInTheDocument();
  });

  it("주소를 그대로 열면 같은 목록이 나온다", async () => {
    renderApp("/orders?status=paid");

    expect(await screen.findByText("GM-20261114-0001")).toBeInTheDocument();
    expect(screen.queryByText("GM-20261114-0002")).not.toBeInTheDocument();
    expect(within(tabs()).getByRole("link", { name: "결제완료" })).toHaveAttribute("aria-current", "page");
    expect(api.requests).toContain("GET /api/orders?status=paid");
  });

  it("해당 상태의 주문이 없으면 안내하고 전체로 돌아갈 수 있다", async () => {
    renderApp("/orders?status=cancelled");
    expect(await screen.findByText("이 상태의 주문이 없어요")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("link", { name: "전체 주문 보기" }));

    expect(await screen.findByText("GM-20261114-0002")).toBeInTheDocument();
  });

  it("주소의 상태가 없는 값이면 전체를 보인다", async () => {
    renderApp("/orders?status=nope");

    expect(await screen.findByText("전체 2건")).toBeInTheDocument();
  });
});
