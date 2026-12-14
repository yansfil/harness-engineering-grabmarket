import { REVIEW_WINDOW_DAYS, type ReportReason, type ReviewReportState, type ReviewResolution, type ReviewSort } from "@grabmarket/contracts";
import type { PhotoType } from "../../shared/domain/image.ts";

export type ReviewStatus = "visible" | "hidden";

/** 리뷰 한 건. 주문 줄에서 온 상품 이름·수량·주문 번호와 가려진 작성자 이름이 붙어 있다. */
export interface Review {
  id: number;
  orderItemId: number;
  productId: number;
  customerId: number;
  rating: number;
  body: string;
  status: ReviewStatus;
  createdAt: Date;
  authorName: string;
  productName: string;
  quantity: number;
  orderNumber: string;
  photoIds: number[];
  /** 보는 사람이 쓴 리뷰인지, 이미 신고했는지 (로그인하지 않았으면 둘 다 false) */
  mine: boolean;
  reportedByMe: boolean;
}

export interface NewReview {
  orderItemId: number;
  productId: number;
  customerId: number;
  rating: number;
  body: string;
  createdAt: Date;
}

/** 구매한 주문 줄. 리뷰를 쓸 수 있는지 판단하는 데 필요한 것만 담는다. */
export interface PurchasedLine {
  orderItemId: number;
  orderId: number;
  orderNumber: string;
  customerId: number;
  productId: number;
  productName: string;
  imageUrl: string;
  quantity: number;
  /** 주문이 배송 완료가 아니면 null */
  deliveredAt: Date | null;
  review: { id: number; rating: number; body: string } | null;
}

export type TargetState = "writable" | "written" | "pending" | "expired";

export interface ReviewTarget extends PurchasedLine {
  writableUntil: Date | null;
  state: TargetState;
}

export interface RatingSummary {
  average: number | null;
  count: number;
  photoCount: number;
  /** 5점부터 1점 순서 */
  distribution: [number, number, number, number, number];
}

export interface ReviewPage {
  total: number;
  reviews: Review[];
}

export interface ReviewListFilter {
  sort: ReviewSort;
  photoOnly: boolean;
  offset: number;
  limit: number;
}

export interface Report {
  id: number;
  reviewId: number;
  reason: ReportReason;
  createdAt: Date;
}

/** 신고된 리뷰 한 건(상담원 · 운영자가 보는 신고 처리 목록). 작성자 이름은 가려져 있다. */
export interface ReportedReview {
  reviewId: number;
  status: ReviewStatus;
  rating: number;
  body: string;
  authorName: string;
  createdAt: Date;
  productId: number;
  productName: string;
  productImageUrl: string;
  /** 주문 당시 상품 이름과 수량(구매 확인 줄) */
  orderedName: string;
  quantity: number;
  reportCount: number;
  reasons: { reason: ReportReason; count: number }[];
  lastReportedAt: Date;
  resolution: { outcome: ReviewResolution; at: Date; byName: string } | null;
}

export interface ReportQueuePage {
  total: number;
  rows: ReportedReview[];
}

export interface NewPhoto {
  customerId: number;
  contentType: PhotoType;
  data: Uint8Array;
  createdAt: Date;
}

export interface StoredPhoto {
  id: number;
  contentType: PhotoType;
  data: Uint8Array;
  /** 붙은 리뷰의 상태. 아직 리뷰에 붙지 않았으면 null */
  reviewStatus: ReviewStatus | null;
}

export interface ReviewRepository {
  findPurchasedLine(orderItemId: number): PurchasedLine | undefined;
  /** 내 주문의 줄들(주문 안 순서). 남의 주문이거나 없으면 undefined */
  listPurchasedLinesOfOrder(orderId: number, customerId: number): PurchasedLine[] | undefined;
  /** 배송이 끝난 내 주문 줄 가운데 since 이후에 배송된 것, 리뷰를 아직 안 쓴 것만 */
  listUnreviewedDeliveredLines(customerId: number, since: Date): PurchasedLine[];

  productExists(productId: number): boolean;
  insertReview(review: NewReview): number;
  findReview(reviewId: number, viewerId: number | null): Review | undefined;
  listProductReviews(productId: number, filter: ReviewListFilter, viewerId: number | null): ReviewPage;
  listReviewsOf(customerId: number): Review[];
  summarize(productId: number): RatingSummary;
  deleteReview(reviewId: number): void;
  /** 바뀌었으면 true, 이미 그 상태였으면 false */
  setStatus(reviewId: number, status: ReviewStatus, by: number, at: Date): boolean;

  findReport(reviewId: number, reporterId: number): Report | undefined;
  insertReport(report: { reviewId: number; reporterId: number; reason: ReportReason; detail: string | null; createdAt: Date }): Report;
  /** pending: 보이는 리뷰에 처리하지 않은 신고가 있음(마지막 신고 최신순), done: 가렸거나 신고를 모두 처리함(처리한 최신순) */
  listReportQueue(state: ReviewReportState, offset: number, limit: number): ReportQueuePage;
  countReportQueue(): Record<ReviewReportState, number>;
  /** 그 리뷰의 처리하지 않은 신고를 모두 닫는다. 닫은 수 */
  resolveOpenReports(reviewId: number, resolution: ReviewResolution, by: number, at: Date): number;

  insertPhoto(photo: NewPhoto): number;
  /** 리뷰에 붙지 않은 사진 중 가장 새로운 keep장만 남기고 지운다 */
  trimPendingPhotos(customerId: number, keep: number): void;
  /** 내가 올린 아직 붙지 않은 사진을 순서대로 리뷰에 붙인다. 하나라도 못 붙이면 false */
  attachPhotos(customerId: number, reviewId: number, photoIds: number[]): boolean;
  findPhoto(photoId: number): StoredPhoto | undefined;
}

/** 배송 완료 시각에서 쓸 수 있는 마지막 시각 */
export function writableUntil(deliveredAt: Date): Date {
  return new Date(deliveredAt.getTime() + REVIEW_WINDOW_DAYS * 24 * 60 * 60 * 1000);
}

export function targetOf(line: PurchasedLine, now: Date): ReviewTarget {
  if (line.review !== null) return { ...line, writableUntil: line.deliveredAt === null ? null : writableUntil(line.deliveredAt), state: "written" };
  if (line.deliveredAt === null) return { ...line, writableUntil: null, state: "pending" };
  const until = writableUntil(line.deliveredAt);
  return { ...line, writableUntil: until, state: now.getTime() <= until.getTime() ? "writable" : "expired" };
}

/** 점수별 개수(5점부터 1점)로 평점 요약을 만든다. 평균은 소수 한 자리. */
export function summarizeRatings(distribution: RatingSummary["distribution"], photoCount: number): RatingSummary {
  const count = distribution.reduce((sum, n) => sum + n, 0);
  const total = distribution.reduce((sum, n, index) => sum + n * (5 - index), 0);
  return { average: count === 0 ? null : Math.round((total / count) * 10) / 10, count, photoCount, distribution };
}
