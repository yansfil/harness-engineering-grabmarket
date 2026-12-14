import type { MyReviewsResponse, ProductDetailResponse, ProductReviewsResponse, Review, ReviewTarget } from "@grabmarket/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { installFakeApi, PRODUCTS } from "../test/fake-api.ts";
import { renderApp } from "../test/render-app.tsx";

const api = installFakeApi();

const USER = { id: 2, email: "customer1@grabmarket.test", name: "김서연", role: "customer", phone: null, address: null };
const BASE = { productId: 1, authorName: "박*호", createdAt: "2026-11-21T03:00:00.000Z", productName: "제주 감귤 3kg", quantity: 1, orderNumber: "GM-20261110-0003", mine: false } as const;

function visible(id: number, rating: number, body: string, extra: Partial<Review> = {}): Review {
  return { ...BASE, id, status: "visible", rating, body, photos: [], reportedByMe: false, ...extra };
}

const SUMMARY: ProductReviewsResponse["summary"] = { average: 4.6, count: 128, photoCount: 31, distribution: [92, 24, 8, 3, 1] };

function openProduct(reviews: (url: URL) => ProductReviewsResponse) {
  const base = PRODUCTS[0];
  if (base === undefined) throw new Error("상품이 없습니다");
  const detail: ProductDetailResponse = {
    product: {
      ...base,
      description: "한 줄 소개",
      story: { eyebrow: "제철", headline: "제목", intro: "소개", points: [], care: { title: "보관", body: "서늘하게" }, info: [] },
      variants: [{ id: 1, optionLabel: "3kg", price: 17_900, stockStatus: "in_stock", imageUrl: "/images/products/p1.webp", note: "한 줄" }],
    },
  };
  api.on("GET /api/products/1", () => ({ json: detail }));
  api.on("GET /api/products/1/reviews", ({ url }) => ({ json: reviews(url) }));
  api.on("GET /api/shipping-policy", () => ({ json: { fee: 3_000, freeThreshold: 30_000 } }));
  return renderApp("/products/1");
}

async function openReviewTab() {
  await userEvent.click(await screen.findByRole("tab", { name: /^리뷰/ }));
}

describe("상품 상세 리뷰 탭", () => {
  it("머리와 탭에 평점과 개수를 보이고, 요약·점수별 개수·숨긴 리뷰 자리·신고함을 그린다", async () => {
    openProduct(() => ({
      summary: SUMMARY,
      total: 3,
      reviews: [
        visible(3, 5, "알이 고르고 새콤달콤해요. 다음에도 시킬게요.", { photos: [{ id: 9, url: "/api/review-photos/9" }] }),
        { ...BASE, id: 2, status: "hidden", authorName: "정*민" },
        visible(1, 3, "두 상자는 괜찮았는데 한 상자는 조금 시었어요.", { reportedByMe: true }),
      ],
    }));
    expect(await screen.findByRole("tab", { name: "리뷰 128" })).toBeInTheDocument();
    expect(screen.getByText("리뷰 128", { selector: "p span" })).toBeInTheDocument();

    await openReviewTab();
    const summary = screen.getByRole("region", { name: "평점 요약" });
    expect(within(summary).getByText("4.6")).toBeInTheDocument();
    expect(within(summary).getByText("리뷰 128개 · 사진 리뷰 31개")).toBeInTheDocument();
    expect(within(within(summary).getByRole("list", { name: "점수별 개수" })).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["5점92", "4점24", "3점8", "2점3", "1점1"]);

    const list = screen.getByRole("region", { name: "리뷰 목록" });
    expect(within(list).getByText("신고가 접수되어 상담원이 가린 리뷰예요")).toBeInTheDocument();
    expect(within(list).getByRole("link", { name: "사진 크게 보기" })).toHaveAttribute("href", "/api/review-photos/9");
    expect(within(list).getAllByRole("button", { name: "신고" })).toHaveLength(1);
    expect(within(list).getByText("신고함")).toBeInTheDocument();
    expect(within(list).queryByRole("button", { name: /리뷰 더 보기/ })).not.toBeInTheDocument();
  });

  it("리뷰가 하나도 없으면 평점 대신 안내를 보인다", async () => {
    openProduct(() => ({ summary: { average: null, count: 0, photoCount: 0, distribution: [0, 0, 0, 0, 0] }, total: 0, reviews: [] }));
    await openReviewTab();
    expect(await screen.findByRole("heading", { name: "아직 등록된 리뷰가 없어요" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "평점 요약" })).not.toBeInTheDocument();
  });

  it("정렬, 사진 리뷰만, 더 보기가 서버 조건으로 다시 읽는다", async () => {
    const rows = Array.from({ length: 5 }, (_, index) => visible(index + 1, 5, `맛있어요 ${index + 1}번째 리뷰입니다`));
    openProduct((url) => ({ summary: SUMMARY, total: url.searchParams.get("photoOnly") === "true" ? 0 : 8, reviews: url.searchParams.get("photoOnly") === "true" ? [] : rows }));
    await openReviewTab();

    await userEvent.click(await screen.findByRole("button", { name: "리뷰 더 보기 (3)" }));
    await waitFor(() => {
      expect(api.requests).toContain("GET /api/products/1/reviews?sort=latest&photoOnly=false&limit=10");
    });
    await userEvent.click(screen.getByRole("button", { name: "평점 높은순" }));
    await waitFor(() => {
      expect(api.requests).toContain("GET /api/products/1/reviews?sort=rating_desc&photoOnly=false&limit=5");
    });
    await userEvent.click(screen.getByRole("checkbox", { name: "사진 리뷰만" }));
    expect(await screen.findByText("조건에 맞는 리뷰가 없어요")).toBeInTheDocument();
    expect(api.requests).toContain("GET /api/products/1/reviews?sort=rating_desc&photoOnly=true&limit=5");
  });

  it("신고 사유를 골라 보내면 신고함으로 바뀐다", async () => {
    let reported = false;
    openProduct(() => ({ summary: SUMMARY, total: 1, reviews: [visible(7, 4, "배송이 빨라서 좋았어요. 포장도 꼼꼼해요.", { reportedByMe: reported })] }));
    let sent: unknown;
    api.on("POST /api/reviews/7/reports", ({ body }) => {
      sent = body;
      reported = true;
      return { status: 201, json: { report: { id: 1, reviewId: 7, reason: "abuse", createdAt: "2026-11-22T00:00:00.000Z" } } };
    });
    await openReviewTab();

    await userEvent.click(await screen.findByRole("button", { name: "신고" }));
    const dialog = screen.getByRole("dialog", { name: "리뷰를 신고할까요?" });
    await userEvent.click(within(dialog).getByRole("radio", { name: "욕설·비방" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "신고하기" }));

    expect(await screen.findByText("신고함")).toBeInTheDocument();
    expect(sent).toEqual({ reason: "abuse" });
  });
});

describe("내 리뷰", () => {
  const TARGET: ReviewTarget = {
    orderItemId: 41,
    orderId: 12,
    orderNumber: "GM-20261120-0007",
    productId: 1,
    productName: "제주 감귤 3kg",
    imageUrl: "/images/products/p1.webp",
    quantity: 2,
    deliveredAt: "2026-11-22T03:00:00.000Z",
    writableUntil: "2026-12-22T03:00:00.000Z",
    state: "writable",
  };

  it("쓸 수 있는 리뷰와 쓴 리뷰를 나눠 보이고, 별점과 10자 이상 본문을 채워야 올릴 수 있다", async () => {
    api.on("GET /api/auth/me", () => ({ json: { user: USER } }));
    let response: MyReviewsResponse = { writable: [TARGET], written: [visible(5, 5, "노른자 색이 진하고 껍질이 단단해요.", { mine: true, productName: "무항생제 계란 15구" })] };
    api.on("GET /api/my/reviews", () => ({ json: response }));
    let sent: unknown;
    api.on("POST /api/reviews", ({ body }) => {
      sent = body;
      response = { writable: [], written: [visible(6, 4, "크기가 들쭉날쭉해요", { mine: true })] };
      return { status: 201, json: { review: visible(6, 4, "크기가 들쭉날쭉해요", { mine: true }) } };
    });
    renderApp("/reviews");

    expect(await screen.findByRole("heading", { name: /^쓸 수 있는 리뷰 1/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "쓴 리뷰 1" })).toBeInTheDocument();
    const written = screen.getByRole("region", { name: "쓴 리뷰" });
    expect(within(written).getByText("무항생제 계란 15구")).toBeInTheDocument();
    expect(within(written).getByRole("button", { name: "삭제" })).toBeInTheDocument();
    expect(screen.getByText(/주문 GM-20261120-0007 · 11-22 배송 완료 · 12-22까지/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "리뷰 쓰기" }));
    const dialog = screen.getByRole("dialog", { name: "리뷰 쓰기" });
    const submit = within(dialog).getByRole("button", { name: "리뷰 올리기" });
    expect(submit).toBeDisabled();

    await userEvent.click(within(dialog).getByRole("radio", { name: /^4점/ }));
    await userEvent.type(within(dialog).getByRole("textbox", { name: "리뷰" }), "너무 짧아요");
    expect(submit).toBeDisabled();
    await userEvent.type(within(dialog).getByRole("textbox", { name: "리뷰" }), " 그래도 맛은 좋아요");
    expect(submit).toBeEnabled();

    await userEvent.click(submit);
    expect(await screen.findByText("리뷰를 올렸어요.")).toBeInTheDocument();
    expect(sent).toEqual({ orderItemId: 41, rating: 4, body: "너무 짧아요 그래도 맛은 좋아요", photoIds: [] });
    expect(await screen.findByRole("heading", { name: /^쓸 수 있는 리뷰 0/ })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("내 리뷰 삭제는 한 번 더 묻고 지운 뒤 목록에서 빠진다", async () => {
    api.on("GET /api/auth/me", () => ({ json: { user: USER } }));
    let deleted = false;
    api.on("GET /api/my/reviews", () => ({ json: { writable: [], written: deleted ? [] : [visible(5, 5, "노른자 색이 진하고 껍질이 단단해요.", { mine: true })] } }));
    api.on("DELETE /api/reviews/5", () => {
      deleted = true;
      return { status: 204 };
    });
    renderApp("/reviews");

    await userEvent.click(await screen.findByRole("button", { name: "삭제" }));
    await userEvent.click(within(screen.getByRole("dialog", { name: "리뷰를 지울까요?" })).getByRole("button", { name: "리뷰 삭제" }));

    expect(await screen.findByText("리뷰를 지웠어요.")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "쓴 리뷰 0" })).toBeInTheDocument();
  });
});
