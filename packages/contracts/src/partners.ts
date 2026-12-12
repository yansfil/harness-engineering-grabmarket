// 바깥 시스템(가짜 결제사 · 택배사 · 알림 채널) 계약. 개발 모드 콘솔(/_partners)과 상담원 화면이 같이 쓴다.
import { z } from "zod";
import { DateTimeSchema, MoneySchema } from "./common.ts";

export const PartnerPaymentStatusSchema = z.enum(["approved", "partially_cancelled", "cancelled"]);
export type PartnerPaymentStatus = z.infer<typeof PartnerPaymentStatusSchema>;
export const PARTNER_PAYMENT_STATUS_LABELS: Record<PartnerPaymentStatus, string> = { approved: "승인", partially_cancelled: "부분 취소", cancelled: "취소" };

export const PartnerPaymentIdSchema = z.string().regex(/^pay_[A-Z0-9]{10}$/);

export const PartnerPaymentSchema = z.object({
  id: PartnerPaymentIdSchema,
  orderNumber: z.string(),
  amount: MoneySchema,
  cancelledAmount: MoneySchema,
  status: PartnerPaymentStatusSchema,
  cardLabel: z.string(),
  approvedAt: DateTimeSchema,
  /** 이 거래로 가맹점에 웹훅을 보낸 횟수(다시 보낸 것 포함) */
  webhookCount: z.number().int().nonnegative(),
});
export type PartnerPayment = z.infer<typeof PartnerPaymentSchema>;

/** 목록은 최신순으로 이 개수까지만 싣는다. */
export const PARTNER_LIST_LIMIT = 100;

export const PartnerPaymentListQuerySchema = z.object({
  q: z.string().trim().max(40).optional(),
  /** 이 시각 이후에 승인된 거래만(화면의 "오늘") */
  from: DateTimeSchema.optional(),
});
export type PartnerPaymentListQuery = z.infer<typeof PartnerPaymentListQuerySchema>;

export const PartnerPaymentListResponseSchema = z.object({
  payments: z.array(PartnerPaymentSchema),
  counts: z.object({
    total: z.number().int().nonnegative(),
    approved: z.number().int().nonnegative(),
    partiallyCancelled: z.number().int().nonnegative(),
    cancelled: z.number().int().nonnegative(),
  }),
  /** 조건에 맞는 거래가 목록보다 많으면 true(최신 PARTNER_LIST_LIMIT건만 실음) */
  truncated: z.boolean(),
});
export type PartnerPaymentListResponse = z.infer<typeof PartnerPaymentListResponseSchema>;

export const PartnerPaymentParamsSchema = z.object({ paymentId: PartnerPaymentIdSchema });

export const PartnerPaymentDetailResponseSchema = z.object({
  payment: PartnerPaymentSchema,
  idempotencyKey: z.string(),
  cancels: z.array(z.object({ amount: MoneySchema, reason: z.string(), createdAt: DateTimeSchema })),
  logs: z.array(z.object({ message: z.string(), at: DateTimeSchema })),
});
export type PartnerPaymentDetailResponse = z.infer<typeof PartnerPaymentDetailResponseSchema>;

export const PartnerWebhookResendResponseSchema = z.object({
  eventId: z.string(),
  type: z.enum(["payment.approved", "payment.cancelled"]),
  responseStatus: z.number().int(),
  detail: PartnerPaymentDetailResponseSchema,
});

export const PartnerParcelSchema = z.object({
  trackingNo: z.string(),
  courierCode: z.string(),
  courierName: z.string(),
  orderNumber: z.string(),
  registeredAt: DateTimeSchema,
  /** 지금 단계 이름(상품 접수 ~ 배송 완료) */
  currentStep: z.string(),
  delivered: z.boolean(),
  events: z.array(z.object({ title: z.string(), location: z.string(), at: DateTimeSchema, done: z.boolean() })),
});
export type PartnerParcel = z.infer<typeof PartnerParcelSchema>;

export const PartnerParcelListQuerySchema = z.object({ q: z.string().trim().max(40).optional() });

export const PartnerParcelListResponseSchema = z.object({
  parcels: z.array(PartnerParcelSchema),
  total: z.number().int().nonnegative(),
  truncated: z.boolean(),
});
export type PartnerParcelListResponse = z.infer<typeof PartnerParcelListResponseSchema>;

export const PartnerMessageChannelSchema = z.enum(["alimtalk", "sms", "ops"]);
export type PartnerMessageChannel = z.infer<typeof PartnerMessageChannelSchema>;
export const PARTNER_MESSAGE_CHANNEL_LABELS: Record<PartnerMessageChannel, string> = { alimtalk: "알림톡", sms: "문자", ops: "운영 알림" };

export const PartnerMessageSchema = z.object({
  id: z.number().int().positive(),
  channel: PartnerMessageChannelSchema,
  to: z.string(),
  template: z.string(),
  body: z.string(),
  result: z.enum(["sent", "failed"]),
  failureReason: z.string().nullable(),
  sender: z.string(),
  createdAt: DateTimeSchema,
});
export type PartnerMessage = z.infer<typeof PartnerMessageSchema>;

export const PartnerMessageListQuerySchema = z.object({
  channel: PartnerMessageChannelSchema.default("alimtalk"),
  q: z.string().trim().max(40).optional(),
});
export type PartnerMessageListQuery = z.input<typeof PartnerMessageListQuerySchema>;

export const PartnerMessageListResponseSchema = z.object({
  channel: PartnerMessageChannelSchema,
  messages: z.array(PartnerMessageSchema),
  counts: z.object({ alimtalk: z.number().int().nonnegative(), sms: z.number().int().nonnegative(), ops: z.number().int().nonnegative() }),
  truncated: z.boolean(),
});
export type PartnerMessageListResponse = z.infer<typeof PartnerMessageListResponseSchema>;
