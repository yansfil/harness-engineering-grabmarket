// 가짜 결제사: 거래, 취소, 웹훅. 실제 돈은 오가지 않고 승인은 늘 바로 된다.

export type PaymentStatus = "approved" | "partially_cancelled" | "cancelled";
export type WebhookType = "payment.approved" | "payment.cancelled";

export interface PartnerPayment {
  id: string;
  idempotencyKey: string;
  orderNumber: string;
  amount: number;
  cancelledAmount: number;
  status: PaymentStatus;
  cardLabel: string;
  approvedAt: Date;
  updatedAt: Date;
}

export interface PaymentCancel {
  paymentId: string;
  idempotencyKey: string;
  amount: number;
  reason: string;
  createdAt: Date;
}

export interface PaymentLog {
  message: string;
  at: Date;
}

export interface WebhookEvent {
  id: string;
  paymentId: string;
  type: WebhookType;
  amount: number;
  createdAt: Date;
}

/** 거래 목록 한 줄: 거래와 웹훅을 보낸 횟수 */
export interface PaymentSummary extends PartnerPayment {
  webhookCount: number;
}

export interface PaymentCounts {
  total: number;
  approved: number;
  partiallyCancelled: number;
  cancelled: number;
}

export interface PaymentSearch {
  /** 주문 번호나 거래 번호의 일부 */
  text: string | null;
  /** 이 시각 이후에 승인된 거래만 */
  approvedFrom: Date | null;
  limit: number;
}

/** 가맹점이 결제사에 보낸 웹훅을 받는 곳. 응답 상태 코드를 돌려준다. */
export interface PaymentWebhookEndpoint {
  receive(event: WebhookEvent): { status: number };
}

/** 그랩마켓 쪽: 받은 결제사 웹훅. 이벤트 번호 하나에 한 줄. */
export interface WebhookReceipt {
  eventId: string;
  paymentId: string;
  type: WebhookType;
  amount: number;
  receivedAt: Date;
}

export interface WebhookReceiptRepository {
  has(eventId: string): boolean;
  insert(receipt: WebhookReceipt): void;
  listForPayment(paymentId: string): WebhookReceipt[];
}

/** 거래 번호 · 이벤트 번호 · 카드 표시를 만든다. 앱은 무작위로, 시드는 고정 시드 난수로 만든다. */
export interface PartnerIds {
  paymentId(): string;
  eventId(): string;
  cardLabel(): string;
}

export interface PaymentRepository {
  findById(id: string): PartnerPayment | undefined;
  findByIdempotencyKey(key: string): PartnerPayment | undefined;
  insert(payment: PartnerPayment): void;
  saveCancelled(id: string, cancelledAmount: number, status: PaymentStatus, at: Date): void;
  findCancel(idempotencyKey: string): PaymentCancel | undefined;
  insertCancel(cancel: PaymentCancel): void;
  listCancels(paymentId: string): PaymentCancel[];
  insertLog(paymentId: string, log: PaymentLog): void;
  listLogs(paymentId: string): PaymentLog[];
  insertEvent(event: WebhookEvent): void;
  latestEvent(paymentId: string): WebhookEvent | undefined;
  insertDelivery(eventId: string, responseStatus: number, at: Date): void;
  countDeliveries(paymentId: string): number;
  search(search: PaymentSearch): PaymentSummary[];
  /** 그 주문 번호의 거래(승인 최신순) */
  listForOrder(orderNumber: string): PaymentSummary[];
  counts(approvedFrom: Date | null): PaymentCounts;
}

/** 테스트 키만 받는다. 실제 키(sk_live_ 등)가 들어오면 결제사가 처음부터 거절한다. 형식은 환경 변수 계약(config.ts)이 검사한다. */
export function isTestSecretKey(key: string): boolean {
  return key.startsWith("sk_test_");
}

/** 웹훅이 가맹점에 닿지 않았을 때 기록하는 상태 코드 */
export const WEBHOOK_UNREACHABLE = 500;

export function remainingOf(payment: PartnerPayment): number {
  return payment.amount - payment.cancelledAmount;
}

export function statusAfterCancel(amount: number, cancelledAmount: number): PaymentStatus {
  if (cancelledAmount >= amount) return "cancelled";
  return cancelledAmount > 0 ? "partially_cancelled" : "approved";
}

export const PAYMENT_STATUS_TEXT: Record<PaymentStatus, string> = {
  approved: "승인",
  partially_cancelled: "부분 취소",
  cancelled: "취소",
};
