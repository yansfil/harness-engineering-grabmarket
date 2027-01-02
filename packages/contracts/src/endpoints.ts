import { z } from "zod";
import { CategoryListResponseSchema, ProductDetailResponseSchema, ProductParamsSchema, ProductSearchQuerySchema, ProductSearchResponseSchema, ProductSuggestQuerySchema, ProductSuggestResponseSchema } from "./catalog.ts";
import { LoginRequestSchema, MeResponseSchema } from "./auth.ts";
import { HealthResponseSchema } from "./common.ts";
import { EventDetailResponseSchema, EventListResponseSchema, EventParamsSchema } from "./events.ts";
import { InboundRequestSchema, InboundResponseSchema, InventoryListResponseSchema, InventoryMovementsResponseSchema, InventoryParamsSchema } from "./inventory.ts";
import {
  AdminOrderListResponseSchema,
  AdminOrderResponseSchema,
  ChangeOrderStatusRequestSchema,
  CancelOrderRequestSchema,
  CreateOrderRequestSchema,
  MyOrderListQuerySchema,
  MyOrderListResponseSchema,
  MyOrderResponseSchema,
  OrderParamsSchema,
  OrderQuoteRequestSchema,
  OrderQuoteResponseSchema,
  OrderResponseSchema,
} from "./orders.ts";
import {
  PartnerMessageListQuerySchema,
  PartnerMessageListResponseSchema,
  PartnerParcelListQuerySchema,
  PartnerParcelListResponseSchema,
  PartnerPaymentDetailResponseSchema,
  PartnerPaymentListQuerySchema,
  PartnerPaymentListResponseSchema,
  PartnerPaymentParamsSchema,
  PartnerWebhookResendResponseSchema,
} from "./partners.ts";
import {
  CreateReviewRequestSchema,
  MyReviewsResponseSchema,
  OrderReviewsResponseSchema,
  ProductReviewsQuerySchema,
  ProductReviewsResponseSchema,
  ReportResponseSchema,
  ReportReviewRequestSchema,
  ReviewOrderParamsSchema,
  ReviewParamsSchema,
  ReviewPhotoParamsSchema,
  ReviewPhotoFileSchema,
  ReviewPhotoUploadResponseSchema,
  ReviewProductParamsSchema,
  ReviewResponseSchema,
  ReviewVisibilityResponseSchema,
  ReviewReportQueueQuerySchema,
  ReviewReportQueueResponseSchema,
  KeepReviewResponseSchema,
} from "./reviews.ts";
import {
  AnswerInquiryRequestSchema,
  AnswerInquiryResponseSchema,
  CreateInquiryRequestSchema,
  InboxQuerySchema,
  InboxResponseSchema,
  InquiryDetailResponseSchema,
  InquiryParamsSchema,
  InquiryPhotoParamsSchema,
  InquiryPhotoUploadResponseSchema,
  MyInquiriesResponseSchema,
  MyInquiryResponseSchema,
  ReplyTemplatesResponseSchema,
  SaveDraftRequestSchema,
  SupportSummaryResponseSchema,
} from "./support.ts";
import { ROUTES } from "./routes.ts";
import { ShippingPolicyResponseSchema } from "./shipping.ts";

/** public: 누구나, user: 로그인한 누구나, customer: 고객만, staff: 상담원 · 관리자, admin: 관리자만, dev: 개발 모드에서만 열림(로그인 없음, 아니면 404) */
export type Access = "public" | "user" | "customer" | "staff" | "admin" | "dev";

export interface Endpoint {
  method: "GET" | "POST" | "DELETE";
  path: string;
  access: Access;
  params?: z.ZodType;
  query?: z.ZodType;
  body?: z.ZodType;
  /** 성공 응답 본문. null이면 204(본문 없음) */
  response: z.ZodType | null;
  /**
   * 무언가를 만드는 API의 성공 상태. 없으면 200이다.
   * always: 늘 201. first: 처음 만들면 201, 같은 멱등 키 · 같은 대상으로 다시 보내 이미 있는 것을 돌려주면 200.
   */
  created?: "always" | "first";
}

/** 모든 API 한눈에. 서버는 이 표대로 라우트를 등록하고, 화면은 이 표의 response로 응답을 검사한다. */
export const ENDPOINTS = {
  health: { method: "GET", path: ROUTES.health, access: "public", response: HealthResponseSchema },

  login: { method: "POST", path: ROUTES.login, access: "public", body: LoginRequestSchema, response: MeResponseSchema },
  logout: { method: "POST", path: ROUTES.logout, access: "public", response: null },
  me: { method: "GET", path: ROUTES.me, access: "user", response: MeResponseSchema },

  listCategories: { method: "GET", path: ROUTES.categories, access: "public", response: CategoryListResponseSchema },
  searchProducts: { method: "GET", path: ROUTES.products, access: "public", query: ProductSearchQuerySchema, response: ProductSearchResponseSchema },
  suggestProducts: { method: "GET", path: ROUTES.productSuggest, access: "public", query: ProductSuggestQuerySchema, response: ProductSuggestResponseSchema },
  getProduct: { method: "GET", path: ROUTES.product, access: "public", params: ProductParamsSchema, response: ProductDetailResponseSchema },

  listEvents: { method: "GET", path: ROUTES.events, access: "public", response: EventListResponseSchema },
  getEvent: { method: "GET", path: ROUTES.event, access: "public", params: EventParamsSchema, response: EventDetailResponseSchema },

  getShippingPolicy: { method: "GET", path: ROUTES.shippingPolicy, access: "public", response: ShippingPolicyResponseSchema },
  quoteOrder: { method: "POST", path: ROUTES.orderQuote, access: "public", body: OrderQuoteRequestSchema, response: OrderQuoteResponseSchema },
  createOrder: { method: "POST", path: ROUTES.orders, access: "customer", body: CreateOrderRequestSchema, response: OrderResponseSchema, created: "first" },
  listMyOrders: { method: "GET", path: ROUTES.orders, access: "customer", query: MyOrderListQuerySchema, response: MyOrderListResponseSchema },
  getMyOrder: { method: "GET", path: ROUTES.order, access: "customer", params: OrderParamsSchema, response: MyOrderResponseSchema },
  cancelOrder: { method: "POST", path: ROUTES.orderCancel, access: "customer", params: OrderParamsSchema, body: CancelOrderRequestSchema, response: OrderResponseSchema },

  listAdminOrders: { method: "GET", path: ROUTES.adminOrders, access: "admin", response: AdminOrderListResponseSchema },
  getAdminOrder: { method: "GET", path: ROUTES.adminOrder, access: "admin", params: OrderParamsSchema, response: AdminOrderResponseSchema },
  changeOrderStatus: { method: "POST", path: ROUTES.adminOrderStatus, access: "admin", params: OrderParamsSchema, body: ChangeOrderStatusRequestSchema, response: AdminOrderResponseSchema },

  listInventory: { method: "GET", path: ROUTES.adminInventory, access: "admin", response: InventoryListResponseSchema },
  listInventoryMovements: { method: "GET", path: ROUTES.adminInventoryMovements, access: "admin", params: InventoryParamsSchema, response: InventoryMovementsResponseSchema },
  registerInbound: { method: "POST", path: ROUTES.adminInventoryInbound, access: "admin", params: InventoryParamsSchema, body: InboundRequestSchema, response: InboundResponseSchema, created: "first" },

  listPartnerPayments: { method: "GET", path: ROUTES.partnerPayments, access: "dev", query: PartnerPaymentListQuerySchema, response: PartnerPaymentListResponseSchema },
  getPartnerPayment: { method: "GET", path: ROUTES.partnerPayment, access: "dev", params: PartnerPaymentParamsSchema, response: PartnerPaymentDetailResponseSchema },
  cancelPartnerPayment: { method: "POST", path: ROUTES.partnerPaymentCancel, access: "dev", params: PartnerPaymentParamsSchema, response: PartnerPaymentDetailResponseSchema },
  resendPartnerWebhook: { method: "POST", path: ROUTES.partnerPaymentWebhookResend, access: "dev", params: PartnerPaymentParamsSchema, response: PartnerWebhookResendResponseSchema },
  listPartnerParcels: { method: "GET", path: ROUTES.partnerParcels, access: "dev", query: PartnerParcelListQuerySchema, response: PartnerParcelListResponseSchema },
  listPartnerMessages: { method: "GET", path: ROUTES.partnerMessages, access: "dev", query: PartnerMessageListQuerySchema, response: PartnerMessageListResponseSchema },
  listProductReviews: { method: "GET", path: ROUTES.productReviews, access: "public", params: ReviewProductParamsSchema, query: ProductReviewsQuerySchema, response: ProductReviewsResponseSchema },
  uploadReviewPhoto: { method: "POST", path: ROUTES.reviewPhotos, access: "customer", body: ReviewPhotoFileSchema, response: ReviewPhotoUploadResponseSchema, created: "always" },
  getReviewPhoto: { method: "GET", path: ROUTES.reviewPhoto, access: "public", params: ReviewPhotoParamsSchema, response: ReviewPhotoFileSchema },
  createReview: { method: "POST", path: ROUTES.reviews, access: "customer", body: CreateReviewRequestSchema, response: ReviewResponseSchema, created: "first" },
  deleteReview: { method: "DELETE", path: ROUTES.review, access: "customer", params: ReviewParamsSchema, response: null },
  reportReview: { method: "POST", path: ROUTES.reviewReports, access: "customer", params: ReviewParamsSchema, body: ReportReviewRequestSchema, response: ReportResponseSchema, created: "first" },
  listMyReviews: { method: "GET", path: ROUTES.myReviews, access: "customer", response: MyReviewsResponseSchema },
  listOrderReviews: { method: "GET", path: ROUTES.orderReviews, access: "customer", params: ReviewOrderParamsSchema, response: OrderReviewsResponseSchema },
  listReviewReports: { method: "GET", path: ROUTES.adminReviewReports, access: "staff", query: ReviewReportQueueQuerySchema, response: ReviewReportQueueResponseSchema },
  hideReview: { method: "POST", path: ROUTES.adminReviewHide, access: "staff", params: ReviewParamsSchema, response: ReviewVisibilityResponseSchema },
  unhideReview: { method: "POST", path: ROUTES.adminReviewUnhide, access: "staff", params: ReviewParamsSchema, response: ReviewVisibilityResponseSchema },
  keepReview: { method: "POST", path: ROUTES.adminReviewKeep, access: "staff", params: ReviewParamsSchema, response: KeepReviewResponseSchema },

  createInquiry: { method: "POST", path: ROUTES.myInquiries, access: "customer", body: CreateInquiryRequestSchema, response: MyInquiryResponseSchema, created: "first" },
  uploadInquiryPhoto: { method: "POST", path: ROUTES.myInquiryPhotos, access: "customer", body: ReviewPhotoFileSchema, response: InquiryPhotoUploadResponseSchema, created: "always" },
  discardInquiryPhoto: { method: "DELETE", path: ROUTES.inquiryPhoto, access: "customer", params: InquiryPhotoParamsSchema, response: null },
  getInquiryPhoto: { method: "GET", path: ROUTES.inquiryPhoto, access: "user", params: InquiryPhotoParamsSchema, response: ReviewPhotoFileSchema },
  listMyInquiries: { method: "GET", path: ROUTES.myInquiries, access: "customer", response: MyInquiriesResponseSchema },
  getSupportSummary: { method: "GET", path: ROUTES.supportSummary, access: "staff", response: SupportSummaryResponseSchema },
  listInquiries: { method: "GET", path: ROUTES.supportInquiries, access: "staff", query: InboxQuerySchema, response: InboxResponseSchema },
  getInquiry: { method: "GET", path: ROUTES.supportInquiry, access: "staff", params: InquiryParamsSchema, response: InquiryDetailResponseSchema },
  assignInquiry: { method: "POST", path: ROUTES.supportInquiryAssign, access: "staff", params: InquiryParamsSchema, response: InquiryDetailResponseSchema },
  saveInquiryDraft: { method: "POST", path: ROUTES.supportInquiryDraft, access: "staff", params: InquiryParamsSchema, body: SaveDraftRequestSchema, response: InquiryDetailResponseSchema },
  answerInquiry: { method: "POST", path: ROUTES.supportInquiryAnswer, access: "staff", params: InquiryParamsSchema, body: AnswerInquiryRequestSchema, response: AnswerInquiryResponseSchema },
  listReplyTemplates: { method: "GET", path: ROUTES.supportTemplates, access: "staff", response: ReplyTemplatesResponseSchema },
} as const satisfies Record<string, Endpoint>;
