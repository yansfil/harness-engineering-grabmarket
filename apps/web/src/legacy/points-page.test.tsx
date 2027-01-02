import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "../test/fake-api.ts";
import { renderApp } from "../test/render-app.tsx";

const api = installFakeApi();

const USER = { id: 2, email: "customer1@grabmarket.test", name: "김하늘", role: "customer", phone: null, address: null };
const EXPIRING = { soonText: null, months: [] };

function row(id: number, description: string, amount: number) {
  return { id, kind: amount > 0 ? "earn" : "use", kindText: amount > 0 ? "적립" : "사용", description, orderId: null, orderNumber: null, amount, balanceAfter: 9_000, createdAt: "2026-11-01T00:00:00.000Z", createdAtText: "11-01 09:00", expiresAt: null };
}

const BY_MONTHS: Record<string, unknown[]> = {
  "1": [row(1, "지난주 적립", 100)],
  "3": [row(1, "지난주 적립", 100), row(2, "두 달 전 사용", -400)],
  "12": [],
};

function serve() {
  api.on("GET /api/auth/me", () => ({ json: { user: USER } }));
  api.on("GET /api/points/expiring", () => ({ json: EXPIRING }));
  api.on("GET /api/points", ({ url }) => ({ json: { balance: 12_345, history: BY_MONTHS[url.searchParams.get("months") ?? ""] ?? [] } }));
}

describe("포인트 내역 기간 필터", () => {
  it("처음에는 3개월이 골라져 있고 3개월 내역을 부른다", async () => {
    serve();
    renderApp("/points");

    expect(await screen.findAllByText("두 달 전 사용")).not.toHaveLength(0);
    expect(screen.getByRole("tab", { name: "3개월" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "1개월" })).toHaveAttribute("aria-selected", "false");
    expect(screen.getByRole("tab", { name: "12개월" })).toHaveAttribute("aria-selected", "false");
    expect(api.requests).toContain("GET /api/points?months=3");
  });

  it("기간을 바꾸면 그 기간 내역만 보이고, 잔액은 그대로다", async () => {
    serve();
    renderApp("/points");
    await screen.findAllByText("두 달 전 사용");

    await userEvent.click(screen.getByRole("tab", { name: "1개월" }));
    await screen.findByRole("tab", { name: "1개월", selected: true });
    expect(await screen.findAllByText("지난주 적립")).not.toHaveLength(0);
    expect(screen.queryAllByText("두 달 전 사용")).toHaveLength(0);
    expect(api.requests).toContain("GET /api/points?months=1");
    expect(screen.getAllByText("12,345P").length).toBeGreaterThan(0);
  });

  it("기간 안에 내역이 없으면 안내 문구를 보여 준다", async () => {
    serve();
    renderApp("/points");
    await screen.findAllByText("두 달 전 사용");

    await userEvent.click(screen.getByRole("tab", { name: "12개월" }));
    const empty = await screen.findByRole("heading", { name: "최근 12개월 동안 포인트 내역이 없어요" });
    expect(within(empty.parentElement as HTMLElement).getByText("주문하면 결제 금액의 1%가 쌓여요")).toBeInTheDocument();
    expect(screen.getAllByText("12,345P").length).toBeGreaterThan(0);
  });
});
