import type { Database } from "@grabmarket/db";
import { likeContains, selectAll } from "../../shared/infra/rows.ts";
import type {
  PartnerPayment,
  PaymentCancel,
  PaymentCounts,
  PaymentLog,
  PaymentRepository,
  PaymentSearch,
  PaymentStatus,
  PaymentSummary,
  WebhookEvent,
  WebhookType,
} from "../domain/payment.ts";

interface PaymentRow {
  id: string;
  idempotency_key: string;
  order_number: string;
  amount: number;
  cancelled_amount: number;
  status: PaymentStatus;
  card_label: string;
  approved_at: string;
  updated_at: string;
}

interface SummaryRow extends PaymentRow {
  webhook_count: number;
}

interface CancelRow {
  payment_id: string;
  idempotency_key: string;
  amount: number;
  reason: string;
  created_at: string;
}

interface EventRow {
  id: string;
  payment_id: string;
  type: WebhookType;
  amount: number;
  created_at: string;
}

function toPayment(row: PaymentRow): PartnerPayment {
  return {
    id: row.id,
    idempotencyKey: row.idempotency_key,
    orderNumber: row.order_number,
    amount: row.amount,
    cancelledAmount: row.cancelled_amount,
    status: row.status,
    cardLabel: row.card_label,
    approvedAt: new Date(row.approved_at),
    updatedAt: new Date(row.updated_at),
  };
}

function toCancel(row: CancelRow): PaymentCancel {
  return { paymentId: row.payment_id, idempotencyKey: row.idempotency_key, amount: row.amount, reason: row.reason, createdAt: new Date(row.created_at) };
}

function toEvent(row: EventRow): WebhookEvent {
  return { id: row.id, paymentId: row.payment_id, type: row.type, amount: row.amount, createdAt: new Date(row.created_at) };
}

export class SqlitePaymentRepository implements PaymentRepository {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  findById(id: string): PartnerPayment | undefined {
    const [row] = selectAll<PaymentRow>(this.#db, "SELECT * FROM partner_payments WHERE id = ?", id);
    return row === undefined ? undefined : toPayment(row);
  }

  findByIdempotencyKey(key: string): PartnerPayment | undefined {
    const [row] = selectAll<PaymentRow>(this.#db, "SELECT * FROM partner_payments WHERE idempotency_key = ?", key);
    return row === undefined ? undefined : toPayment(row);
  }

  insert(payment: PartnerPayment): void {
    this.#db
      .prepare(
        "INSERT INTO partner_payments (id, idempotency_key, order_number, amount, cancelled_amount, status, card_label, approved_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(
        payment.id,
        payment.idempotencyKey,
        payment.orderNumber,
        payment.amount,
        payment.cancelledAmount,
        payment.status,
        payment.cardLabel,
        payment.approvedAt.toISOString(),
        payment.updatedAt.toISOString(),
      );
  }

  saveCancelled(id: string, cancelledAmount: number, status: PaymentStatus, at: Date): void {
    this.#db.prepare("UPDATE partner_payments SET cancelled_amount = ?, status = ?, updated_at = ? WHERE id = ?").run(cancelledAmount, status, at.toISOString(), id);
  }

  findCancel(idempotencyKey: string): PaymentCancel | undefined {
    const [row] = selectAll<CancelRow>(this.#db, "SELECT * FROM partner_payment_cancels WHERE idempotency_key = ?", idempotencyKey);
    return row === undefined ? undefined : toCancel(row);
  }

  insertCancel(cancel: PaymentCancel): void {
    this.#db
      .prepare("INSERT INTO partner_payment_cancels (payment_id, idempotency_key, amount, reason, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(cancel.paymentId, cancel.idempotencyKey, cancel.amount, cancel.reason, cancel.createdAt.toISOString());
  }

  listCancels(paymentId: string): PaymentCancel[] {
    return selectAll<CancelRow>(this.#db, "SELECT * FROM partner_payment_cancels WHERE payment_id = ? ORDER BY id", paymentId).map(toCancel);
  }

  insertLog(paymentId: string, log: PaymentLog): void {
    this.#db.prepare("INSERT INTO partner_payment_logs (payment_id, message, at) VALUES (?, ?, ?)").run(paymentId, log.message, log.at.toISOString());
  }

  listLogs(paymentId: string): PaymentLog[] {
    return selectAll<{ message: string; at: string }>(this.#db, "SELECT message, at FROM partner_payment_logs WHERE payment_id = ? ORDER BY id", paymentId).map((row) => ({
      message: row.message,
      at: new Date(row.at),
    }));
  }

  insertEvent(event: WebhookEvent): void {
    this.#db
      .prepare("INSERT INTO partner_webhook_events (id, payment_id, type, amount, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(event.id, event.paymentId, event.type, event.amount, event.createdAt.toISOString());
  }

  latestEvent(paymentId: string): WebhookEvent | undefined {
    const [row] = selectAll<EventRow>(this.#db, "SELECT * FROM partner_webhook_events WHERE payment_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1", paymentId);
    return row === undefined ? undefined : toEvent(row);
  }

  insertDelivery(eventId: string, responseStatus: number, at: Date): void {
    this.#db.prepare("INSERT INTO partner_webhook_deliveries (event_id, response_status, delivered_at) VALUES (?, ?, ?)").run(eventId, responseStatus, at.toISOString());
  }

  countDeliveries(paymentId: string): number {
    const [row] = selectAll<{ n: number }>(
      this.#db,
      "SELECT COUNT(*) AS n FROM partner_webhook_deliveries d JOIN partner_webhook_events e ON e.id = d.event_id WHERE e.payment_id = ?",
      paymentId,
    );
    return row?.n ?? 0;
  }

  listForOrder(orderNumber: string): PaymentSummary[] {
    return selectAll<SummaryRow>(
      this.#db,
      `SELECT p.*, (SELECT COUNT(*) FROM partner_webhook_deliveries d JOIN partner_webhook_events e ON e.id = d.event_id WHERE e.payment_id = p.id) AS webhook_count
         FROM partner_payments p WHERE p.order_number = ? ORDER BY p.approved_at DESC, p.rowid DESC`,
      orderNumber,
    ).map((row) => ({ ...toPayment(row), webhookCount: row.webhook_count }));
  }

  search(search: PaymentSearch): PaymentSummary[] {
    const where: string[] = [];
    const params: string[] = [];
    if (search.text !== null) {
      where.push("(p.order_number LIKE ? ESCAPE '\\' OR p.id LIKE ? ESCAPE '\\')");
      params.push(likeContains(search.text), likeContains(search.text));
    }
    if (search.approvedFrom !== null) {
      where.push("p.approved_at >= ?");
      params.push(search.approvedFrom.toISOString());
    }
    const rows = selectAll<SummaryRow>(
      this.#db,
      `SELECT p.*, (SELECT COUNT(*) FROM partner_webhook_deliveries d JOIN partner_webhook_events e ON e.id = d.event_id WHERE e.payment_id = p.id) AS webhook_count
         FROM partner_payments p
        ${where.length === 0 ? "" : `WHERE ${where.join(" AND ")}`}
        ORDER BY p.approved_at DESC, p.rowid DESC
        LIMIT ${String(search.limit)}`,
      ...params,
    );
    return rows.map((row) => ({ ...toPayment(row), webhookCount: row.webhook_count }));
  }

  counts(approvedFrom: Date | null): PaymentCounts {
    const rows = selectAll<{ status: PaymentStatus; n: number }>(
      this.#db,
      `SELECT status, COUNT(*) AS n FROM partner_payments ${approvedFrom === null ? "" : "WHERE approved_at >= ?"} GROUP BY status`,
      ...(approvedFrom === null ? [] : [approvedFrom.toISOString()]),
    );
    const of = (status: PaymentStatus): number => rows.find((row) => row.status === status)?.n ?? 0;
    const counts = { approved: of("approved"), partiallyCancelled: of("partially_cancelled"), cancelled: of("cancelled") };
    return { total: counts.approved + counts.partiallyCancelled + counts.cancelled, ...counts };
  }
}
