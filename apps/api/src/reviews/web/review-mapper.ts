import {
  type MyReviewsResponse,
  type OrderReviewsResponse,
  type ProductReviewsResponse,
  type RatingSummary as RatingSummaryDto,
  type ReportResponse,
  type Review as ReviewDto,
  type ReviewResponse,
  type ReviewTarget as ReviewTargetDto,
  type ReviewVisibilityResponse,
  type ReviewReportQueueResponse,
  type KeepReviewResponse,
  ROUTES,
  buildPath,
} from "@grabmarket/contracts";
import type { ProductReviews, ReportQueue, VisibilityResult } from "../application/review-service.ts";
import type { RatingSummary, Report, Review, ReviewTarget } from "../domain/review.ts";

export function toReviewDto(review: Review): ReviewDto {
  const base = {
    id: review.id,
    productId: review.productId,
    authorName: review.authorName,
    createdAt: review.createdAt.toISOString(),
    productName: review.productName,
    quantity: review.quantity,
    orderNumber: review.orderNumber,
    mine: review.mine,
  };
  if (review.status === "hidden") return { ...base, status: "hidden" };
  return {
    ...base,
    status: "visible",
    rating: review.rating,
    body: review.body,
    photos: review.photoIds.map((id) => ({ id, url: buildPath(ROUTES.reviewPhoto, { photoId: id }) })),
    reportedByMe: review.reportedByMe,
  };
}

export function toSummaryDto(summary: RatingSummary): RatingSummaryDto {
  return { average: summary.average, count: summary.count, photoCount: summary.photoCount, distribution: summary.distribution };
}

export function toProductReviewsDto(result: ProductReviews): ProductReviewsResponse {
  return { summary: toSummaryDto(result.summary), total: result.total, reviews: result.reviews.map(toReviewDto) };
}

export function toReviewResponse(review: Review): ReviewResponse {
  return { review: toReviewDto(review) };
}

export function toReportDto(report: Report): ReportResponse {
  return { report: { id: report.id, reviewId: report.reviewId, reason: report.reason, createdAt: report.createdAt.toISOString() } };
}

export function toVisibilityDto(result: VisibilityResult): ReviewVisibilityResponse {
  return { reviewId: result.reviewId, productId: result.productId, status: result.status, rating: toSummaryDto(result.rating) };
}

export function toTargetDto(target: ReviewTarget): ReviewTargetDto {
  return {
    orderItemId: target.orderItemId,
    orderId: target.orderId,
    orderNumber: target.orderNumber,
    productId: target.productId,
    productName: target.productName,
    imageUrl: target.imageUrl,
    quantity: target.quantity,
    deliveredAt: target.deliveredAt?.toISOString() ?? null,
    writableUntil: target.writableUntil?.toISOString() ?? null,
    state: target.state,
  };
}

export function toOrderReviewsDto(targets: ReviewTarget[]): OrderReviewsResponse {
  return { targets: targets.map(toTargetDto) };
}

export function toMyReviewsDto(result: { writable: ReviewTarget[]; written: Review[] }): MyReviewsResponse {
  return { writable: result.writable.map(toTargetDto), written: result.written.map(toReviewDto) };
}

export function toReportQueueDto(queue: ReportQueue): ReviewReportQueueResponse {
  return {
    rows: queue.rows.map(({ review, rating }) => ({
      review: {
        id: review.reviewId,
        status: review.status,
        rating: review.rating,
        body: review.body,
        authorName: review.authorName,
        createdAt: review.createdAt.toISOString(),
        productName: review.orderedName,
        quantity: review.quantity,
      },
      product: { id: review.productId, name: review.productName, imageUrl: review.productImageUrl, rating: rating.average, reviewCount: rating.count },
      reports: { count: review.reportCount, reasons: review.reasons, lastReportedAt: review.lastReportedAt.toISOString() },
      resolution: review.resolution === null ? null : { outcome: review.resolution.outcome, at: review.resolution.at.toISOString(), byName: review.resolution.byName },
    })),
    total: queue.total,
    page: queue.page,
    pageSize: queue.pageSize,
    counts: queue.counts,
  };
}

export function toKeepDto(result: { reviewId: number; closed: number }): KeepReviewResponse {
  return { reviewId: result.reviewId, closed: result.closed };
}
