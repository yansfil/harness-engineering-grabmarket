import type { Clock } from "@grabmarket/shared";
import type { PaymentWebhookEndpoint, WebhookEvent, WebhookReceipt, WebhookReceiptRepository } from "../domain/payment.ts";

/**
 * 그랩마켓이 결제사 웹훅을 받는 곳. 같은 이벤트가 다시 와도(결제사가 다시 보냄) 한 번만 남기고 200으로 답한다.
 */
export class PaymentWebhookReceiver implements PaymentWebhookEndpoint {
  readonly #receipts: WebhookReceiptRepository;
  readonly #clock: Clock;

  constructor(receipts: WebhookReceiptRepository, clock: Clock) {
    this.#receipts = receipts;
    this.#clock = clock;
  }

  receive(event: WebhookEvent): { status: number } {
    if (!this.#receipts.has(event.id)) {
      this.#receipts.insert({ eventId: event.id, paymentId: event.paymentId, type: event.type, amount: event.amount, receivedAt: this.#clock.now() });
    }
    return { status: 200 };
  }

  receiptsFor(paymentId: string): WebhookReceipt[] {
    return this.#receipts.listForPayment(paymentId);
  }
}
