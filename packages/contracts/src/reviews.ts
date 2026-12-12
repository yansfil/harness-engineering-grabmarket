import { z } from "zod";
import { DateTimeSchema, IdSchema } from "./common.ts";

/** 배송 완료한 날부터 이 날수 안에만 리뷰를 쓸 수 있다. */
export const REVIEW_WINDOW_DAYS = 30;
export const REVIEW_BODY_MIN = 10;
export const REVIEW_BODY_MAX = 1000;
export const REVIEW_PHOTO_MAX_COUNT = 3;
export const REVIEW_PHOTO_MAX_BYTES = 3 * 1024 * 1024;
export const REVIEW_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const REVIEW_PAGE_SIZE = 5;

export const RatingSchema = z.number().int().min(1).max(5);

export const ReviewParamsSchema = z.object({ reviewId: z.coerce.number().int().positive() });
export const ReviewPhotoParamsSchema = z.object({ photoId: z.coerce.number().int().positive() });
export const ReviewProductParamsSchema = z.object({ productId: z.coerce.number().int().positive() });
export const ReviewOrderParamsSchema = z.object({ orderId: z.coerce.number().int().positive() });

export const ReviewSortSchema = z.enum(["latest", "rating_desc", "rating_asc"]);
export type ReviewSort = z.infer<typeof ReviewSortSchema>;
export const REVIEW_SORT_LABELS: Record<ReviewSort, string> = { latest: "최신순", rating_desc: "평점 높은순", rating_asc: "평점 낮은순" };

export const ReviewPhotoSchema = z.object({ id: IdSchema, url: z.string() });
export type ReviewPhoto = z.infer<typeof ReviewPhotoSchema>;

const ReviewBaseSchema = z.object({
  id: IdSchema,
  productId: IdSchema,
  /** 가운데 글자를 가린 작성자 이름. 예: 김*연 */
  authorName: z.string(),
  createdAt: DateTimeSchema,
  /** 구매 확인 줄: 주문 당시 상품 이름 */
  productName: z.string(),
  quantity: z.number().int().positive(),
  orderNumber: z.string(),
  /** 로그인한 사람이 쓴 리뷰면 true. 신고 대신 삭제를 보여 준다. */
  mine: z.boolean(),
});

/**
 * 보이는 리뷰는 별점·본문·사진이 있고, 숨겨진 리뷰는 그것들이 없다(자리와 날짜만 남는다).
 * 숨겨진 리뷰는 평점 계산에서 빠진다.
 */
export const ReviewSchema = z.discriminatedUnion("status", [
  ReviewBaseSchema.extend({
    status: z.literal("visible"),
    rating: RatingSchema,
    body: z.string(),
    photos: z.array(ReviewPhotoSchema),
    /** 로그인한 사람이 이미 신고했으면 true */
    reportedByMe: z.boolean(),
  }),
  ReviewBaseSchema.extend({ status: z.literal("hidden") }),
]);
export type Review = z.infer<typeof ReviewSchema>;

export const RatingSummarySchema = z.object({
  /** 소수 한 자리. 리뷰가 없으면 null */
  average: z.number().min(1).max(5).nullable(),
  count: z.number().int().nonnegative(),
  photoCount: z.number().int().nonnegative(),
  /** 점수별 개수, 5점부터 1점 순서 */
  distribution: z.tuple([
    z.number().int().nonnegative(),
    z.number().int().nonnegative(),
    z.number().int().nonnegative(),
    z.number().int().nonnegative(),
    z.number().int().nonnegative(),
  ]),
});
export type RatingSummary = z.infer<typeof RatingSummarySchema>;

export const ProductReviewsQuerySchema = z.object({
  sort: ReviewSortSchema.default("latest"),
  photoOnly: z.stringbool().default(false),
  offset: z.coerce.number().int().nonnegative().default(0),
  limit: z.coerce.number().int().min(1).max(50).default(REVIEW_PAGE_SIZE),
});
export type ProductReviewsQuery = z.infer<typeof ProductReviewsQuerySchema>;
export type ProductReviewsInput = z.input<typeof ProductReviewsQuerySchema>;

/**
 * GET /api/products/:productId/reviews (로그인 불필요). 없는 상품이면 404 NOT_FOUND
 * summary는 숨김·삭제를 뺀 평점이다. reviews는 숨긴 리뷰를 자리만 남겨 함께 준다(사진 리뷰만 볼 때는 뺀다).
 * total은 이 조건의 리뷰 줄 수이고, offset + reviews.length < total이면 더 있다.
 */
export const ProductReviewsResponseSchema = z.object({
  summary: RatingSummarySchema,
  total: z.number().int().nonnegative(),
  reviews: z.array(ReviewSchema),
});
export type ProductReviewsResponse = z.infer<typeof ProductReviewsResponseSchema>;

/** 이미지 파일 본문. 화면은 Blob 그대로 보내고(callApi), 서버는 raw 본문으로 받는다. JSON이 아니라서 callApi로 읽는 응답은 아니다. */
export const ReviewPhotoFileSchema = z.custom<Blob>((value) => value instanceof Blob, { message: "이미지 파일이 필요합니다" });

/** POST /api/review-photos (고객) 본문은 이미지 파일 그대로(image/jpeg·png·webp, 3MB 이하). 리뷰에 붙기 전 사진은 한 사람에 3장까지만 남는다. */
export const ReviewPhotoUploadResponseSchema = z.object({ photo: ReviewPhotoSchema });
export type ReviewPhotoUploadResponse = z.infer<typeof ReviewPhotoUploadResponseSchema>;

/**
 * POST /api/reviews (고객) → 201 ReviewResponseSchema.
 * 배송 완료한 내 주문 줄에만, 주문 줄당 한 번 쓴다. 같은 내용을 다시 보내면 200과 처음 리뷰다.
 */
export const CreateReviewRequestSchema = z.object({
  orderItemId: IdSchema,
  rating: RatingSchema,
  body: z.string().trim().min(REVIEW_BODY_MIN).max(REVIEW_BODY_MAX),
  photoIds: z
    .array(IdSchema)
    .max(REVIEW_PHOTO_MAX_COUNT)
    .refine((ids) => new Set(ids).size === ids.length, { message: "같은 사진을 두 번 붙일 수 없습니다" })
    .default([]),
});
export type CreateReviewRequest = z.infer<typeof CreateReviewRequestSchema>;
export type CreateReviewInput = z.input<typeof CreateReviewRequestSchema>;

export const ReviewResponseSchema = z.object({ review: ReviewSchema });
export type ReviewResponse = z.infer<typeof ReviewResponseSchema>;

export const ReportReasonSchema = z.enum(["spam", "abuse", "privacy", "unrelated", "other"]);
export type ReportReason = z.infer<typeof ReportReasonSchema>;
export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  spam: "광고·홍보",
  abuse: "욕설·비방",
  privacy: "개인정보 노출",
  unrelated: "상품과 무관한 내용",
  other: "기타",
};

/** POST /api/reviews/:reviewId/reports (고객) → 201. 내 리뷰는 신고할 수 없고(403), 같은 리뷰를 다시 신고하면 200과 처음 신고다. */
export const ReportReviewRequestSchema = z.object({
  reason: ReportReasonSchema,
  detail: z.string().trim().max(200).optional(),
});
export type ReportReviewRequest = z.infer<typeof ReportReviewRequestSchema>;
export type ReportReviewInput = z.input<typeof ReportReviewRequestSchema>;

export const ReportResponseSchema = z.object({
  report: z.object({ id: IdSchema, reviewId: IdSchema, reason: ReportReasonSchema, createdAt: DateTimeSchema }),
});
export type ReportResponse = z.infer<typeof ReportResponseSchema>;

export const ReviewStatusSchema = z.enum(["visible", "hidden"]);
export type ReviewStatus = z.infer<typeof ReviewStatusSchema>;

/**
 * POST /api/admin/reviews/:reviewId/hide 와 /unhide (상담원 · 운영자). 이미 그 상태면 그대로 200.
 * 가리면 그 리뷰의 처리하지 않은 신고가 모두 「가림」으로 닫힌다.
 * rating은 바뀐 뒤의 그 상품 평점이다.
 */
export const ReviewVisibilityResponseSchema = z.object({
  reviewId: IdSchema,
  productId: IdSchema,
  status: ReviewStatusSchema,
  rating: RatingSummarySchema,
});
export type ReviewVisibilityResponse = z.infer<typeof ReviewVisibilityResponseSchema>;

/** 구매한 주문 줄과 그 리뷰 상태. 내 리뷰와 주문 상세가 쓴다. */
export const ReviewTargetSchema = z.object({
  orderItemId: IdSchema,
  orderId: IdSchema,
  orderNumber: z.string(),
  productId: IdSchema,
  productName: z.string(),
  imageUrl: z.string(),
  quantity: z.number().int().positive(),
  /** 배송이 끝나지 않았으면 null */
  deliveredAt: DateTimeSchema.nullable(),
  /** 이 시각까지 쓸 수 있다. 배송이 끝나지 않았으면 null */
  writableUntil: DateTimeSchema.nullable(),
  /** 지금 쓸 수 있으면 writable, 이미 썼으면 written, 아직 배송 전이면 pending, 기간이 지났으면 expired */
  state: z.enum(["writable", "written", "pending", "expired"]),
});
export type ReviewTarget = z.infer<typeof ReviewTargetSchema>;

/** GET /api/orders/:orderId/reviews (고객). 내 주문의 줄마다 리뷰 상태. 남의 주문은 404 */
export const OrderReviewsResponseSchema = z.object({ targets: z.array(ReviewTargetSchema) });
export type OrderReviewsResponse = z.infer<typeof OrderReviewsResponseSchema>;

/** GET /api/my/reviews (고객). writable은 지금 쓸 수 있는 줄(마감 빠른 순), written은 내가 쓴 리뷰(최신순) */
export const MyReviewsResponseSchema = z.object({
  writable: z.array(ReviewTargetSchema),
  written: z.array(ReviewSchema),
});
export type MyReviewsResponse = z.infer<typeof MyReviewsResponseSchema>;

// ---- 리뷰 신고 처리 (상담원 · 운영자) ----

export const REVIEW_REPORT_PAGE_SIZE = 20;

/** pending 처리 대기(보이는 리뷰에 처리하지 않은 신고가 있음), done 처리함(가렸거나 그대로 두기로 한 리뷰) */
export const ReviewReportStateSchema = z.enum(["pending", "done"]);
export type ReviewReportState = z.infer<typeof ReviewReportStateSchema>;

/** GET /api/admin/reviews/reports 쿼리 */
export const ReviewReportQueueQuerySchema = z.object({
  state: ReviewReportStateSchema.default("pending"),
  page: z.coerce.number().int().positive().default(1),
});
export type ReviewReportQueueQuery = z.infer<typeof ReviewReportQueueQuerySchema>;
export type ReviewReportQueueInput = z.input<typeof ReviewReportQueueQuerySchema>;

export const ReviewResolutionSchema = z.enum(["kept", "hidden"]);
export type ReviewResolution = z.infer<typeof ReviewResolutionSchema>;

/** 신고된 리뷰 한 건: 리뷰(숨겨져 있어도 본문까지 보인다), 상품과 지금 평점, 신고 사유별 수, 처리 기록 */
export const ReportedReviewSchema = z.object({
  review: z.object({
    id: IdSchema,
    status: ReviewStatusSchema,
    rating: RatingSchema,
    body: z.string(),
    authorName: z.string(),
    createdAt: DateTimeSchema,
    productName: z.string(),
    quantity: z.number().int().positive(),
  }),
  product: z.object({
    id: IdSchema,
    name: z.string(),
    imageUrl: z.string(),
    rating: z.number().min(1).max(5).nullable(),
    reviewCount: z.number().int().nonnegative(),
  }),
  reports: z.object({
    /** 아직 처리하지 않은 신고 수(처리함에서는 마지막 처리 때 닫은 신고까지 모두) */
    count: z.number().int().positive(),
    reasons: z.array(z.object({ reason: ReportReasonSchema, count: z.number().int().positive() })),
    lastReportedAt: DateTimeSchema,
  }),
  /** 마지막 처리. 처리 대기면 null */
  resolution: z.object({ outcome: ReviewResolutionSchema, at: DateTimeSchema, byName: z.string() }).nullable(),
});
export type ReportedReview = z.infer<typeof ReportedReviewSchema>;

/** GET /api/admin/reviews/reports (상담원 · 운영자). 처리 대기는 마지막 신고 최신순, 처리함은 처리한 최신순 */
export const ReviewReportQueueResponseSchema = z.object({
  rows: z.array(ReportedReviewSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  counts: z.object({ pending: z.number().int().nonnegative(), done: z.number().int().nonnegative() }),
});
export type ReviewReportQueueResponse = z.infer<typeof ReviewReportQueueResponseSchema>;

/** POST /api/admin/reviews/:reviewId/keep (상담원 · 운영자). 신고를 확인하고 그대로 둔다. closed는 이번에 닫은 신고 수(이미 닫혔으면 0) */
export const KeepReviewResponseSchema = z.object({ reviewId: IdSchema, closed: z.number().int().nonnegative() });
export type KeepReviewResponse = z.infer<typeof KeepReviewResponseSchema>;
