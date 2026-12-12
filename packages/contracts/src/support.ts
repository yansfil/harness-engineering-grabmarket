import { z } from "zod";
import { DateTimeSchema, IdempotencyKeySchema, IdParamSchema, IdSchema, MoneySchema } from "./common.ts";
import { OrderStatusSchema } from "./orders.ts";
import { REVIEW_PHOTO_MAX_BYTES, REVIEW_PHOTO_MAX_COUNT, REVIEW_PHOTO_TYPES } from "./reviews.ts";

// 고객센터: 고객 1:1 문의, 상담원 문의함 · 문의 상세 · 답변, 답변 템플릿(보기 전용)

export const InquiryCategorySchema = z.enum(["order_payment", "delivery", "return_refund", "product", "other"]);
export type InquiryCategory = z.infer<typeof InquiryCategorySchema>;
export const INQUIRY_CATEGORY_LABELS: Record<InquiryCategory, string> = {
  order_payment: "주문 · 결제",
  delivery: "배송",
  return_refund: "반품 · 환불",
  product: "상품",
  other: "기타",
};

/** new 새 문의 → working 답변 중(상담원이 맡음) → answered 답변 완료 */
export const InquiryStatusSchema = z.enum(["new", "working", "answered"]);
export type InquiryStatus = z.infer<typeof InquiryStatusSchema>;
export const INQUIRY_STATUS_LABELS: Record<InquiryStatus, string> = { new: "새 문의", working: "답변 중", answered: "답변 완료" };

export const INQUIRY_TITLE_MAX = 80;
export const INQUIRY_BODY_MAX = 2000;
export const ANSWER_BODY_MAX = 2000;
export const INQUIRY_PAGE_SIZE = 20;
/** 문의 사진의 장수 · 크기 · 종류 상한은 리뷰 사진과 같다. */
export const INQUIRY_PHOTO_MAX_COUNT = REVIEW_PHOTO_MAX_COUNT;
export const INQUIRY_PHOTO_MAX_BYTES = REVIEW_PHOTO_MAX_BYTES;
export const INQUIRY_PHOTO_TYPES = REVIEW_PHOTO_TYPES;

export const InquiryPhotoParamsSchema = z.object({ photoId: IdParamSchema });
export const InquiryPhotoSchema = z.object({ id: IdSchema, url: z.string() });
export type InquiryPhoto = z.infer<typeof InquiryPhotoSchema>;

/**
 * POST /api/my/inquiry-photos (고객) 본문은 이미지 파일 그대로(image/jpeg·png·webp, 3MB 이하).
 * 문의에 붙기 전 사진은 한 시간이 지나면 지워지고, 한 사람이 9장을 가지고 있으면 새 사진은 400이다.
 * DELETE /api/inquiry-photos/:photoId (고객)는 아직 붙지 않은 내 사진을 지운다.
 */
export const InquiryPhotoUploadResponseSchema = z.object({ photo: InquiryPhotoSchema });
export type InquiryPhotoUploadResponse = z.infer<typeof InquiryPhotoUploadResponseSchema>;

export const InquiryParamsSchema = z.object({ inquiryId: IdParamSchema });

const TitleSchema = z.string().trim().min(2, "제목을 두 글자 이상 적어 주세요").max(INQUIRY_TITLE_MAX, `제목은 ${String(INQUIRY_TITLE_MAX)}자까지 적을 수 있어요`);
const BodySchema = z.string().trim().min(5, "내용을 다섯 글자 이상 적어 주세요").max(INQUIRY_BODY_MAX, `내용은 ${String(INQUIRY_BODY_MAX)}자까지 적을 수 있어요`);

/**
 * POST /api/my/inquiries (고객). 관련 주문은 내 주문만 고를 수 있다. 사진은 먼저 올린 내 사진 번호를 보낸다(3장까지).
 * 같은 키로 같은 문의를 다시 보내면 처음 문의를 200으로 돌려준다.
 */
export const CreateInquiryRequestSchema = z.object({
  idempotencyKey: IdempotencyKeySchema,
  category: InquiryCategorySchema,
  orderId: IdSchema.nullable(),
  title: TitleSchema,
  body: BodySchema,
  photoIds: z
    .array(IdSchema)
    .max(INQUIRY_PHOTO_MAX_COUNT)
    .refine((ids) => new Set(ids).size === ids.length, { message: "같은 사진을 두 번 붙일 수 없습니다" })
    .default([]),
});
export type CreateInquiryRequest = z.infer<typeof CreateInquiryRequestSchema>;

export const InquiryAnswerSchema = z.object({
  body: z.string(),
  agentName: z.string(),
  answeredAt: DateTimeSchema,
});

export const InquiryOrderRefSchema = z.object({ id: IdSchema, orderNumber: z.string() });

/** 고객이 보는 내 문의 한 건. 답변이 달리면 answer가 생긴다. */
export const MyInquirySchema = z.object({
  id: IdSchema,
  category: InquiryCategorySchema,
  status: InquiryStatusSchema,
  title: z.string(),
  body: z.string(),
  order: InquiryOrderRefSchema.nullable(),
  createdAt: DateTimeSchema,
  photos: z.array(InquiryPhotoSchema),
  answer: InquiryAnswerSchema.nullable(),
});
export type MyInquiry = z.infer<typeof MyInquirySchema>;

export const MyInquiryResponseSchema = z.object({ inquiry: MyInquirySchema });
export type MyInquiryResponse = z.infer<typeof MyInquiryResponseSchema>;

/** GET /api/my/inquiries (고객). 최신순 */
export const MyInquiriesResponseSchema = z.object({ inquiries: z.array(MyInquirySchema) });
export type MyInquiriesResponse = z.infer<typeof MyInquiriesResponseSchema>;

// ---- 상담원 · 운영자 ----

export const InboxStatusFilterSchema = z.enum(["all", "new", "working", "answered"]);
export type InboxStatusFilter = z.infer<typeof InboxStatusFilterSchema>;
/** all 전체, me 나에게 배정, none 미배정 */
export const InboxAssigneeFilterSchema = z.enum(["all", "me", "none"]);
export type InboxAssigneeFilter = z.infer<typeof InboxAssigneeFilterSchema>;

/** GET /api/support/inquiries 쿼리. q는 주문번호나 고객 이름의 일부 */
export const InboxQuerySchema = z.object({
  status: InboxStatusFilterSchema.default("all"),
  category: InquiryCategorySchema.optional(),
  assignee: InboxAssigneeFilterSchema.default("all"),
  q: z.string().trim().max(50).optional(),
  page: z.coerce.number().int().positive().default(1),
});
export type InboxQuery = z.infer<typeof InboxQuerySchema>;
export type InboxQueryInput = z.input<typeof InboxQuerySchema>;

export const InboxRowSchema = z.object({
  id: IdSchema,
  status: InquiryStatusSchema,
  category: InquiryCategorySchema,
  title: z.string(),
  /** 가운데 글자를 가린 고객 이름. 연락처는 문의 상세에서만 보인다 */
  customerName: z.string(),
  orderNumber: z.string().nullable(),
  createdAt: DateTimeSchema,
  assigneeName: z.string().nullable(),
});
export type InboxRow = z.infer<typeof InboxRowSchema>;

export const InquiryCountsSchema = z.object({
  all: z.number().int().nonnegative(),
  new: z.number().int().nonnegative(),
  working: z.number().int().nonnegative(),
  answered: z.number().int().nonnegative(),
});
export type InquiryCounts = z.infer<typeof InquiryCountsSchema>;

/** GET /api/support/inquiries (상담원 · 운영자). 새 문의가 먼저, 같은 상태 안에서는 받은 시각 최신순. counts는 거르기 전 전체 수 */
export const InboxResponseSchema = z.object({
  rows: z.array(InboxRowSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  counts: InquiryCountsSchema,
});
export type InboxResponse = z.infer<typeof InboxResponseSchema>;

/** GET /api/support/summary (상담원 · 운영자). 상담원 머리 메뉴의 숫자 */
export const SupportSummaryResponseSchema = z.object({
  newInquiries: z.number().int().nonnegative(),
  pendingReviewReports: z.number().int().nonnegative(),
});
export type SupportSummaryResponse = z.infer<typeof SupportSummaryResponseSchema>;

export const SupportCustomerSchema = z.object({
  id: IdSchema,
  name: z.string(),
  email: z.string(),
  phone: z.string().nullable(),
  address: z.string().nullable(),
  joinedAt: DateTimeSchema,
  orderCount: z.number().int().nonnegative(),
  inquiryCount: z.number().int().nonnegative(),
});
export type SupportCustomer = z.infer<typeof SupportCustomerSchema>;

/** 문의에 걸린 주문: 줄과 결제 내역(쿠폰 · 포인트 · 결제 금액 · 환불) */
export const SupportOrderSchema = z.object({
  id: IdSchema,
  orderNumber: z.string(),
  status: OrderStatusSchema,
  createdAt: DateTimeSchema,
  items: z.array(z.object({ productName: z.string(), quantity: z.number().int().positive(), lineTotal: MoneySchema })),
  subtotal: MoneySchema,
  shippingFee: MoneySchema,
  couponDiscount: MoneySchema,
  pointUsed: MoneySchema,
  paidAmount: MoneySchema,
  refundedAmount: MoneySchema,
});
export type SupportOrder = z.infer<typeof SupportOrderSchema>;

export const SupportOrderRowSchema = z.object({
  id: IdSchema,
  orderNumber: z.string(),
  status: OrderStatusSchema,
  total: MoneySchema,
  createdAt: DateTimeSchema,
  firstItemName: z.string(),
  itemCount: z.number().int().positive(),
});
export type SupportOrderRow = z.infer<typeof SupportOrderRowSchema>;

/** 결제사 쪽 거래(partners 결제사 조회) */
export const SupportPaymentSchema = z.object({
  id: z.string(),
  status: z.enum(["approved", "partially_cancelled", "cancelled"]),
  amount: MoneySchema,
  cancelledAmount: MoneySchema,
  cardLabel: z.string(),
  approvedAt: DateTimeSchema,
  webhookCount: z.number().int().nonnegative(),
});
export type SupportPayment = z.infer<typeof SupportPaymentSchema>;

/** 택배사 쪽 송장(partners 택배사 조회) */
export const SupportParcelSchema = z.object({
  trackingNo: z.string(),
  courierName: z.string(),
  delivered: z.boolean(),
  /** 가장 최근에 지난 단계. 아직 아무 단계도 지나지 않았으면 null */
  lastEvent: z.object({ title: z.string(), at: DateTimeSchema }).nullable(),
});
export type SupportParcel = z.infer<typeof SupportParcelSchema>;

/** 이 고객 번호로 보낸 알림톡 · 문자(partners 발신함 조회) */
export const SupportMessageSchema = z.object({
  id: IdSchema,
  channel: z.enum(["alimtalk", "sms"]),
  template: z.string(),
  body: z.string(),
  result: z.enum(["sent", "failed"]),
  failureReason: z.string().nullable(),
  createdAt: DateTimeSchema,
});
export type SupportMessage = z.infer<typeof SupportMessageSchema>;

export const SUPPORT_MESSAGE_LIMIT = 10;
export const SUPPORT_RECENT_ORDER_LIMIT = 5;

export const SupportInquirySchema = z.object({
  id: IdSchema,
  status: InquiryStatusSchema,
  category: InquiryCategorySchema,
  title: z.string(),
  body: z.string(),
  createdAt: DateTimeSchema,
  photos: z.array(InquiryPhotoSchema),
  assignee: z.object({ id: IdSchema, name: z.string() }).nullable(),
  /** 「답변 중으로 두기」로 저장해 둔 답변 */
  draftAnswer: z.string().nullable(),
  answer: InquiryAnswerSchema.extend({
    templateId: IdSchema.nullable(),
    /** 답변이 고객에게 보낸 알림톡(발신함의 그 건). 고객 번호가 없어 보내지 않았으면 null */
    notification: z.object({ result: z.enum(["sent", "failed"]), failureReason: z.string().nullable(), sentAt: DateTimeSchema }).nullable(),
  }).nullable(),
});
export type SupportInquiry = z.infer<typeof SupportInquirySchema>;

/**
 * GET /api/support/inquiries/:inquiryId (상담원 · 운영자). 문의와 그 고객 · 주문 · 결제사 거래 · 송장 · 보낸 알림을 한 번에.
 * order와 payments · parcels는 문의에 걸린 주문의 것이고, 주문이 없는 문의면 비어 있다. recentOrders는 그 고객의 최근 주문이다.
 */
export const InquiryDetailResponseSchema = z.object({
  inquiry: SupportInquirySchema,
  customer: SupportCustomerSchema,
  order: SupportOrderSchema.nullable(),
  recentOrders: z.array(SupportOrderRowSchema),
  payments: z.array(SupportPaymentSchema),
  parcels: z.array(SupportParcelSchema),
  messages: z.array(SupportMessageSchema),
});
export type InquiryDetailResponse = z.infer<typeof InquiryDetailResponseSchema>;

/** POST /api/support/inquiries/:inquiryId/draft. 나에게 배정하고 답변 중으로 둔다. 본문이 비면 저장한 답변을 지운다 */
export const SaveDraftRequestSchema = z.object({ body: z.string().max(ANSWER_BODY_MAX) });
export type SaveDraftRequest = z.infer<typeof SaveDraftRequestSchema>;

/**
 * POST /api/support/inquiries/:inquiryId/answer. 답변을 남기고 고객에게 알림톡을 보낸다(발신함에 남는다).
 * 이미 답한 문의에 같은 본문을 다시 보내면 알림을 다시 보내지 않고 200, 다른 본문이면 409 INQUIRY_ALREADY_ANSWERED.
 */
export const AnswerInquiryRequestSchema = z.object({
  body: z.string().trim().min(1, "답변을 적어 주세요").max(ANSWER_BODY_MAX, `답변은 ${String(ANSWER_BODY_MAX)}자까지 적을 수 있어요`),
  templateId: IdSchema.nullable(),
});
export type AnswerInquiryRequest = z.infer<typeof AnswerInquiryRequestSchema>;

/** 답변 결과. 알림 결과는 inquiry.answer.notification에 있다. repeated는 같은 답변을 다시 보낸 것(알림은 다시 보내지 않음) */
export const AnswerInquiryResponseSchema = InquiryDetailResponseSchema.extend({ repeated: z.boolean() });
export type AnswerInquiryResponse = z.infer<typeof AnswerInquiryResponseSchema>;

// ---- 답변 템플릿 ----

/** 템플릿 본문에 쓸 수 있는 자리. 문의 상세에서 고르면 그 문의의 고객 · 주문 값으로 채운다 */
export const TEMPLATE_FIELDS = ["고객명", "주문번호", "상품명", "송장번호", "택배사"] as const;
export type TemplateField = (typeof TEMPLATE_FIELDS)[number];

/** {고객명} 같은 자리를 값으로 바꾼다. 값이 없는 자리는 그대로 두어 상담원이 보고 고치게 한다 */
export function fillTemplate(body: string, values: Partial<Record<TemplateField, string>>): string {
  return body.replace(/\{([^{}]+)\}/g, (whole, name: string) => values[name as TemplateField] ?? whole);
}

export const ReplyTemplateSchema = z.object({
  id: IdSchema,
  category: InquiryCategorySchema,
  title: z.string(),
  body: z.string(),
  /** 최근 30일 동안 이 템플릿으로 보낸 답변 수 */
  usedLast30Days: z.number().int().nonnegative(),
  updatedAt: DateTimeSchema,
});
export type ReplyTemplate = z.infer<typeof ReplyTemplateSchema>;

/** GET /api/support/templates (상담원 · 운영자). 분류 순서, 분류 안에서는 정한 순서. 보기 전용이다 */
export const ReplyTemplatesResponseSchema = z.object({ templates: z.array(ReplyTemplateSchema) });
export type ReplyTemplatesResponse = z.infer<typeof ReplyTemplatesResponseSchema>;
