import type { Database } from "@grabmarket/db";
import { selectAll } from "../../shared/infra/rows.ts";
import type { WebhookReceipt, WebhookReceiptRepository, WebhookType } from "../domain/payment.ts";

interface ReceiptRow {
  event_id: string;
  payment_id: string;
  type: WebhookType;
  amount: number;
  received_at: string;
}

export class SqliteWebhookReceiptRepository implements WebhookReceiptRepository {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  has(eventId: string): boolean {
    return selectAll<{ event_id: string }>(this.#db, "SELECT event_id FROM payment_webhook_receipts WHERE event_id = ?", eventId).length > 0;
  }

  insert(receipt: WebhookReceipt): void {
    this.#db
      .prepare("INSERT INTO payment_webhook_receipts (event_id, payment_id, type, amount, received_at) VALUES (?, ?, ?, ?, ?)")
      .run(receipt.eventId, receipt.paymentId, receipt.type, receipt.amount, receipt.receivedAt.toISOString());
  }

  listForPayment(paymentId: string): WebhookReceipt[] {
    return selectAll<ReceiptRow>(this.#db, "SELECT * FROM payment_webhook_receipts WHERE payment_id = ? ORDER BY received_at, rowid", paymentId).map((row) => ({
      eventId: row.event_id,
      paymentId: row.payment_id,
      type: row.type,
      amount: row.amount,
      receivedAt: new Date(row.received_at),
    }));
  }
}
