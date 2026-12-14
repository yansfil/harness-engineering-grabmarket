import { REVIEW_PHOTO_MAX_COUNT, REVIEW_REPORT_PAGE_SIZE, REVIEW_WINDOW_DAYS, type ReportReason, type ReviewReportState } from "@grabmarket/contracts";
import type { Clock } from "@grabmarket/shared";
import type { UnitOfWork } from "../../shared/application/unit-of-work.ts";
import { DomainError, notFound } from "../../shared/domain/domain-error.ts";
import type { PhotoType } from "../../shared/domain/image.ts";
import { isStaff, type SessionUser } from "../../shared/domain/session-user.ts";
import {
  type RatingSummary,
  type Report,
  type ReportedReview,
  type Review,
  type ReviewListFilter,
  type ReviewPage,
  type ReviewRepository,
  type ReviewStatus,
  type ReviewTarget,
  type StoredPhoto,
  targetOf,
} from "../domain/review.ts";

export interface WriteReviewRequest {
  orderItemId: number;
  rating: number;
  body: string;
  photoIds: number[];
}

export interface ProductReviews extends ReviewPage {
  summary: RatingSummary;
}

export interface ReportQueue {
  rows: { review: ReportedReview; rating: RatingSummary }[];
  total: number;
  page: number;
  pageSize: number;
  counts: Record<ReviewReportState, number>;
}

export interface VisibilityResult {
  reviewId: number;
  productId: number;
  status: ReviewStatus;
  rating: RatingSummary;
}

/** 리뷰를 쓰고, 신고하고, 숨기고, 지우는 유일한 곳. 평점은 저장하지 않고 보이는 리뷰에서 읽을 때마다 계산한다. */
export class ReviewService {
  readonly #reviews: ReviewRepository;
  readonly #uow: UnitOfWork;
  readonly #clock: Clock;

  constructor(reviews: ReviewRepository, uow: UnitOfWork, clock: Clock) {
    this.#reviews = reviews;
    this.#uow = uow;
    this.#clock = clock;
  }

  productReviews(viewer: SessionUser | null, productId: number, filter: ReviewListFilter): ProductReviews {
    if (!this.#reviews.productExists(productId)) throw notFound("상품");
    const page = this.#reviews.listProductReviews(productId, filter, viewer?.id ?? null);
    return { ...page, summary: this.#reviews.summarize(productId) };
  }

  /** 내 주문의 줄마다 리뷰 상태. 남의 주문이면 없는 주문과 같게 404다. */
  orderTargets(customer: SessionUser, orderId: number): ReviewTarget[] {
    const lines = this.#reviews.listPurchasedLinesOfOrder(orderId, customer.id);
    if (lines === undefined) throw notFound("주문");
    const now = this.#clock.now();
    return lines.map((line) => targetOf(line, now));
  }

  /** 지금 쓸 수 있는 줄(마감이 빠른 순)과 내가 쓴 리뷰(최신순) */
  myReviews(customer: SessionUser): { writable: ReviewTarget[]; written: Review[] } {
    const now = this.#clock.now();
    const since = new Date(now.getTime() - REVIEW_WINDOW_DAYS * 24 * 60 * 60 * 1000);
    const writable = this.#reviews
      .listUnreviewedDeliveredLines(customer.id, since)
      .map((line) => targetOf(line, now))
      .filter((target) => target.state === "writable")
      .sort((a, b) => (a.writableUntil?.getTime() ?? 0) - (b.writableUntil?.getTime() ?? 0) || a.orderItemId - b.orderItemId);
    return { writable, written: this.#reviews.listReviewsOf(customer.id) };
  }

  /**
   * 사진 한 장을 올린다. 리뷰에 붙기 전 사진은 한 사람에 REVIEW_PHOTO_MAX_COUNT장까지만 남고,
   * 넘치면 가장 오래된 것부터 지운다(리뷰를 쓰다 만 사진이 쌓이지 않는다).
   */
  uploadPhoto(customer: SessionUser, photo: { contentType: PhotoType; data: Uint8Array }): number {
    return this.#uow.run(() => {
      const id = this.#reviews.insertPhoto({ customerId: customer.id, ...photo, createdAt: this.#clock.now() });
      this.#reviews.trimPendingPhotos(customer.id, REVIEW_PHOTO_MAX_COUNT);
      return id;
    });
  }

  /** 내가 지금 쓸 수 있는 주문 줄에만 쓴다. 같은 별점·본문을 다시 보내면 처음 리뷰를 그대로 돌려준다. */
  write(customer: SessionUser, request: WriteReviewRequest): { created: boolean; review: Review } {
    return this.#uow.run(() => {
      const line = this.#reviews.findPurchasedLine(request.orderItemId);
      if (line === undefined || line.customerId !== customer.id) throw notFound("주문 상품");
      const target = targetOf(line, this.#clock.now());
      if (target.state === "written" && target.review !== null) {
        const existing = this.#requireReview(target.review.id, customer.id);
        if (target.review.rating === request.rating && target.review.body === request.body) return { created: false, review: existing };
        throw new DomainError("REVIEW_ALREADY_WRITTEN", "이 상품에는 이미 리뷰를 쓰셨어요.");
      }
      if (target.state === "pending") throw new DomainError("REVIEW_NOT_WRITABLE", "배송이 끝난 상품만 리뷰를 쓸 수 있어요.");
      if (target.state === "expired") throw new DomainError("REVIEW_NOT_WRITABLE", `배송 완료 후 ${REVIEW_WINDOW_DAYS}일이 지나 리뷰를 쓸 수 없어요.`);
      const reviewId = this.#reviews.insertReview({
        orderItemId: line.orderItemId,
        productId: line.productId,
        customerId: customer.id,
        rating: request.rating,
        body: request.body,
        createdAt: this.#clock.now(),
      });
      if (!this.#reviews.attachPhotos(customer.id, reviewId, request.photoIds)) throw notFound("사진");
      return { created: true, review: this.#requireReview(reviewId, customer.id) };
    });
  }

  /** 작성자 본인만 지운다. 사진과 신고도 함께 지워지고 평점이 다시 계산된다. 운영자가 가린 리뷰는 지울 수 없다(지우고 다시 쓰면 숨김이 풀리기 때문). */
  remove(customer: SessionUser, reviewId: number): void {
    this.#uow.run(() => {
      const review = this.#requireReview(reviewId, customer.id);
      if (review.customerId !== customer.id) throw new DomainError("FORBIDDEN", "내가 쓴 리뷰만 지울 수 있어요.");
      if (review.status === "hidden") throw new DomainError("FORBIDDEN", "운영자가 가린 리뷰는 지울 수 없어요.");
      this.#reviews.deleteReview(reviewId);
    });
  }

  /** 다른 사람의 보이는 리뷰를 신고한다. 같은 사람이 다시 신고하면 처음 신고를 돌려준다. */
  report(customer: SessionUser, reviewId: number, reason: ReportReason, detail: string | undefined): { created: boolean; report: Report } {
    return this.#uow.run(() => {
      const review = this.#requireReview(reviewId, customer.id);
      if (review.customerId === customer.id) throw new DomainError("FORBIDDEN", "내가 쓴 리뷰는 신고할 수 없어요.");
      if (review.status === "hidden") throw notFound("리뷰");
      const existing = this.#reviews.findReport(reviewId, customer.id);
      if (existing !== undefined) return { created: false, report: existing };
      const report = this.#reviews.insertReport({
        reviewId,
        reporterId: customer.id,
        reason,
        detail: detail === undefined || detail === "" ? null : detail,
        createdAt: this.#clock.now(),
      });
      return { created: true, report };
    });
  }

  /** 신고 처리 목록(상담원·운영자). 줄마다 그 상품의 지금 평점이 붙는다. */
  reportQueue(state: ReviewReportState, page: number): ReportQueue {
    const { total, rows } = this.#reviews.listReportQueue(state, (page - 1) * REVIEW_REPORT_PAGE_SIZE, REVIEW_REPORT_PAGE_SIZE);
    return {
      rows: rows.map((review) => ({ review, rating: this.#reviews.summarize(review.productId) })),
      total,
      page,
      pageSize: REVIEW_REPORT_PAGE_SIZE,
      counts: this.#reviews.countReportQueue(),
    };
  }

  /** 신고 처리 대기 수(상담원 머리 메뉴의 숫자) */
  pendingReportCount(): number {
    return this.#reviews.countReportQueue().pending;
  }

  /** 신고를 확인하고 리뷰를 그대로 둔다(상담원·운영자). 처리하지 않은 신고만 닫으므로 다시 보내도 결과가 같다. */
  keep(staff: SessionUser, reviewId: number): { reviewId: number; closed: number } {
    return this.#uow.run(() => {
      this.#requireReview(reviewId, null);
      return { reviewId, closed: this.#reviews.resolveOpenReports(reviewId, "kept", staff.id, this.#clock.now()) };
    });
  }

  /** 리뷰를 숨기거나 되살린다(상담원·운영자). 이미 그 상태면 아무것도 바꾸지 않는다. 숨기면 처리하지 않은 신고가 「가림」으로 닫힌다. */
  setVisibility(staff: SessionUser, reviewId: number, status: ReviewStatus): VisibilityResult {
    return this.#uow.run(() => {
      const review = this.#requireReview(reviewId, null);
      const at = this.#clock.now();
      this.#reviews.setStatus(reviewId, status, staff.id, at);
      if (status === "hidden") this.#reviews.resolveOpenReports(reviewId, "hidden", staff.id, at);
      return { reviewId, productId: review.productId, status, rating: this.#reviews.summarize(review.productId) };
    });
  }

  /** 사진 파일. 숨겨진 리뷰의 사진은 직원만 볼 수 있고, 아직 리뷰에 붙지 않은 사진은 아무도 못 본다. */
  photo(viewer: SessionUser | null, photoId: number): StoredPhoto {
    const photo = this.#reviews.findPhoto(photoId);
    if (photo?.reviewStatus == null) throw notFound("사진");
    if (photo.reviewStatus === "hidden" && (viewer === null || !isStaff(viewer))) throw notFound("사진");
    return photo;
  }

  #requireReview(reviewId: number, viewerId: number | null): Review {
    const review = this.#reviews.findReview(reviewId, viewerId);
    if (review === undefined) throw notFound("리뷰");
    return review;
  }
}
