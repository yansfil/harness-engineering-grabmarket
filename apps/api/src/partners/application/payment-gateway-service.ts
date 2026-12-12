import type { Clock } from "@grabmarket/shared";
import type { UnitOfWork } from "../../shared/application/unit-of-work.ts";
import { DomainError, notFound } from "../../shared/domain/domain-error.ts";
import {
  type PartnerIds,
  type PartnerPayment,
  type PaymentCounts,
  type PaymentLog,
  type PaymentCancel,
  type PaymentRepository,
  type PaymentSummary,
  type PaymentWebhookEndpoint,
  remainingOf,
  statusAfterCancel,
  isTestSecretKey,
  WEBHOOK_UNREACHABLE,
  type WebhookEvent,
  type WebhookType,
} from "../domain/payment.ts";

export interface ApproveInput {
  /** 가맹점이 정한 멱등 키. 같은 키로 다시 보내면 처음 거래를 돌려준다. */
  idempotencyKey: string;
  orderNumber: string;
  amount: number;
}

export interface CancelInput {
  idempotencyKey: string;
  amount: number;
  reason: string;
}

export interface PaymentDetail {
  payment: PartnerPayment;
  webhookCount: number;
  cancels: PaymentCancel[];
  logs: PaymentLog[];
}

export interface WebhookResend {
  event: WebhookEvent;
  responseStatus: number;
}

/**
 * 가짜 결제사. 승인은 바로 응답하고, 승인 · 취소마다 가맹점에 웹훅을 보낸다.
 * 승인 · 취소는 멱등 키로 한 번만 반영된다. 부분 취소도 받는다.
 */
export class PaymentGatewayService {
  readonly #payments: PaymentRepository;
  readonly #endpoint: PaymentWebhookEndpoint;
  readonly #ids: PartnerIds;
  readonly #uow: UnitOfWork;
  readonly #clock: Clock;

  constructor(payments: PaymentRepository, endpoint: PaymentWebhookEndpoint, ids: PartnerIds, uow: UnitOfWork, clock: Clock, secretKey: string) {
    if (!isTestSecretKey(secretKey)) throw new Error("결제사 키는 sk_test_로 시작하는 테스트 키여야 합니다");
    this.#payments = payments;
    this.#endpoint = endpoint;
    this.#ids = ids;
    this.#uow = uow;
    this.#clock = clock;
  }

  approve(input: ApproveInput): PartnerPayment {
    if (!Number.isInteger(input.amount) || input.amount <= 0) throw new RangeError(`승인 금액은 1원 이상의 정수여야 합니다: ${String(input.amount)}`);
    return this.#uow.run(() => {
      const now = this.#clock.now();
      const existing = this.#payments.findByIdempotencyKey(input.idempotencyKey);
      if (existing !== undefined) {
        if (existing.orderNumber !== input.orderNumber || existing.amount !== input.amount) {
          throw new DomainError("IDEMPOTENCY_KEY_REUSED", "같은 멱등 키로 다른 결제를 승인할 수 없습니다.");
        }
        this.#payments.insertLog(existing.id, { message: "같은 멱등 키로 승인 요청이 다시 옴 · 처음 거래를 돌려줌", at: now });
        return existing;
      }
      const payment: PartnerPayment = {
        id: this.#ids.paymentId(),
        idempotencyKey: input.idempotencyKey,
        orderNumber: input.orderNumber,
        amount: input.amount,
        cancelledAmount: 0,
        status: "approved",
        cardLabel: this.#ids.cardLabel(),
        approvedAt: now,
        updatedAt: now,
      };
      this.#payments.insert(payment);
      this.#payments.insertLog(payment.id, { message: "그랩마켓이 승인 요청 · 멱등 키 처음 봄", at: now });
      this.#payments.insertLog(payment.id, { message: "카드사 승인", at: now });
      this.#publish(payment.id, "payment.approved", payment.amount);
      return payment;
    });
  }

  /** 거래의 일부나 전부를 취소한다. 남은 금액보다 많이는 취소할 수 없다. */
  cancel(paymentId: string, input: CancelInput): PartnerPayment {
    if (!Number.isInteger(input.amount) || input.amount <= 0) throw new RangeError(`취소 금액은 1원 이상의 정수여야 합니다: ${String(input.amount)}`);
    return this.#uow.run(() => {
      const payment = this.#mustFind(paymentId);
      const done = this.#payments.findCancel(input.idempotencyKey);
      if (done !== undefined) {
        if (done.paymentId !== paymentId || done.amount !== input.amount) {
          throw new DomainError("IDEMPOTENCY_KEY_REUSED", "같은 멱등 키로 다른 취소를 보낼 수 없습니다.");
        }
        return payment;
      }
      const remaining = remainingOf(payment);
      if (remaining === 0) throw new DomainError("PAYMENT_NOT_CANCELLABLE", "이미 전부 취소된 거래예요.");
      if (input.amount > remaining) throw new DomainError("PAYMENT_NOT_CANCELLABLE", `남은 금액(${String(remaining)}원)보다 많이 취소할 수 없어요.`);
      const now = this.#clock.now();
      const cancelledAmount = payment.cancelledAmount + input.amount;
      const status = statusAfterCancel(payment.amount, cancelledAmount);
      this.#payments.insertCancel({ paymentId, idempotencyKey: input.idempotencyKey, amount: input.amount, reason: input.reason, createdAt: now });
      this.#payments.saveCancelled(paymentId, cancelledAmount, status, now);
      this.#payments.insertLog(paymentId, { message: `${status === "cancelled" ? "전체" : "부분"} 취소 ${String(input.amount)}원 · ${input.reason}`, at: now });
      this.#publish(paymentId, "payment.cancelled", input.amount);
      return this.#mustFind(paymentId);
    });
  }

  /**
   * 남은 금액을 모두 취소한다(주문 취소 · 콘솔의 결제 취소). 이미 전부 취소된 거래면 바꾸지 않고 그대로 돌려준다
   * (콘솔에서 먼저 취소한 거래의 주문을 취소해도 같은 결과에 닿는다).
   */
  cancelRemaining(paymentId: string, input: Omit<CancelInput, "amount">): PartnerPayment {
    return this.#uow.run(() => {
      const done = this.#payments.findCancel(input.idempotencyKey);
      if (done !== undefined) return this.cancel(paymentId, { ...input, amount: done.amount });
      const payment = this.#mustFind(paymentId);
      const remaining = remainingOf(payment);
      if (remaining === 0) {
        this.#payments.insertLog(paymentId, { message: `취소 요청 · 이미 전부 취소된 거래 · ${input.reason}`, at: this.#clock.now() });
        return payment;
      }
      return this.cancel(paymentId, { ...input, amount: remaining });
    });
  }

  /** 거래의 마지막 웹훅을 같은 이벤트 번호로 다시 보낸다. 가맹점은 이벤트 번호로 중복을 걸러야 한다. */
  resendLatestWebhook(paymentId: string): WebhookResend {
    return this.#uow.run(() => {
      this.#mustFind(paymentId);
      const event = this.#payments.latestEvent(paymentId);
      if (event === undefined) throw new Error(`거래 ${paymentId}에 보낸 웹훅이 없습니다`);
      this.#payments.insertLog(paymentId, { message: `웹훅 ${event.type} 다시 보냄`, at: this.#clock.now() });
      return { event, responseStatus: this.#deliver(event) };
    });
  }

  find(paymentId: string): PartnerPayment | undefined {
    return this.#payments.findById(paymentId);
  }

  detail(paymentId: string): PaymentDetail {
    const payment = this.#mustFind(paymentId);
    return {
      payment,
      webhookCount: this.#payments.countDeliveries(paymentId),
      cancels: this.#payments.listCancels(paymentId),
      logs: this.#payments.listLogs(paymentId),
    };
  }

  /** 그 주문 번호의 거래(승인 최신순). 상담원 문의 상세가 쓴다. */
  forOrder(orderNumber: string): PaymentSummary[] {
    return this.#payments.listForOrder(orderNumber);
  }

  search(text: string | null, approvedFrom: Date | null, limit: number): { payments: PaymentSummary[]; counts: PaymentCounts } {
    return { payments: this.#payments.search({ text, approvedFrom, limit }), counts: this.#payments.counts(approvedFrom) };
  }

  #mustFind(paymentId: string): PartnerPayment {
    const payment = this.#payments.findById(paymentId);
    if (payment === undefined) throw notFound("결제사 거래");
    return payment;
  }

  #publish(paymentId: string, type: WebhookType, amount: number): void {
    const event: WebhookEvent = { id: this.#ids.eventId(), paymentId, type, amount, createdAt: this.#clock.now() };
    this.#payments.insertEvent(event);
    this.#deliver(event);
  }

  /** 웹훅을 보내고 응답을 남긴다. 가맹점이 받지 못해도 결제사 쪽 거래는 그대로이고, 콘솔에서 다시 보낼 수 있다. */
  #deliver(event: WebhookEvent): number {
    this.#payments.insertLog(event.paymentId, { message: `웹훅 ${event.type} 보냄`, at: this.#clock.now() });
    let status: number;
    try {
      status = this.#endpoint.receive(event).status;
    } catch (error) {
      status = WEBHOOK_UNREACHABLE;
      console.error(
        JSON.stringify({
          event: "partner_webhook_failed",
          paymentId: event.paymentId,
          eventId: event.id,
          type: event.type,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    }
    const at = this.#clock.now();
    this.#payments.insertDelivery(event.id, status, at);
    this.#payments.insertLog(event.paymentId, { message: `그랩마켓 응답 ${String(status)}`, at });
    return status;
  }
}
