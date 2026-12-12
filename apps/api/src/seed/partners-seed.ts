// 바깥 시스템 시드: 주문마다 짝인 결제사 거래(카드로 낸 금액이 있는 주문만)와, 반품 환불의 부분 취소,
// 등록된 송장의 택배사 기록, 최근 며칠 동안 보낸 알림의 알림톡 발신 기록. 거래는 실제 결제사 서비스를 같은 규칙(멱등 키 · 웹훅)으로 거쳐 만든다.
// 번호(거래 · 이벤트 · 카드)는 고정 시드 난수에서만 나오므로 db:reset을 다시 해도 같은 데이터다.
import type { Database } from "@grabmarket/db";
import { composePartners, DEFAULT_PARTNERS } from "../composition.ts";
import { markChannelFailed } from "../notifications/infra/notificationDao.ts";
import { alimtalkFor } from "../notifications/notificationQueue.ts";
import { partnerIdsFrom } from "../partners/infra/partner-ids.ts";
import { SqliteParcelRepository } from "../partners/infra/sqlite-parcel-repository.ts";
import type { UnitOfWork } from "../shared/application/unit-of-work.ts";
import { selectAll } from "../shared/infra/rows.ts";
import { Prng } from "./prng.ts";
import { SeedClock } from "./seed-clock.ts";

const PRNG_SEED = 20_261_123;
/** 발신함에는 시드 기준일 전 이만큼의 날 동안 보낸 알림만 알림톡 기록으로 채운다. */
const RECENT_MESSAGE_DAYS = 3;
const DAY_MS = 86_400_000;

interface PaidOrderRow {
  order_id: number;
  order_number: string;
  paid_amount: number;
  created_at: string;
}

interface RefundRow {
  order_id: number;
  request_no: string;
  refund_amount: number;
  decided_at: string;
}

interface ShipmentRow {
  order_number: string;
  courier_code: string;
  tracking_no: string;
  registered_at: string;
  delivered_at: string | null;
}

interface SentNotificationRow {
  id: number;
  type: string;
  payload: string;
  notification_id: number;
  sent_at: string;
  phone: string | null;
}

type SeedEvent = { kind: "approve"; at: Date; order: PaidOrderRow } | { kind: "refund"; at: Date; refund: RefundRow };

/** 주문 · 결제 내역 · 반품 · 송장 · 알림 시드가 끝난 뒤에 부른다. */
export function seedPartners(db: Database, uow: UnitOfWork, baseDate: Date): void {
  const prng = new Prng(PRNG_SEED);
  const clock = new SeedClock(new Date(0));
  const { payments, messaging } = composePartners(db, clock, uow, { ...DEFAULT_PARTNERS, pointCheckDelayMs: 0 }, partnerIdsFrom((bound) => prng.int(0, bound - 1)));

  const paid = selectAll<PaidOrderRow>(
    db,
    `SELECT op.order_id, o.order_number, op.paid_amount, o.created_at
       FROM order_payments op JOIN orders o ON o.id = op.order_id
      WHERE op.paid_amount > 0`,
  );
  const refunds = selectAll<RefundRow>(
    db,
    "SELECT order_id, request_no, refund_amount, decided_at FROM return_requests WHERE kind = 'return' AND state = 'approved' AND refund_amount > 0",
  );
  const events: SeedEvent[] = [
    ...paid.map((order): SeedEvent => ({ kind: "approve", at: new Date(Date.parse(order.created_at) + 1000), order })),
    ...refunds.map((refund): SeedEvent => ({ kind: "refund", at: new Date(refund.decided_at), refund })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime() || orderIdOf(a) - orderIdOf(b));

  const linkPayment = db.prepare("UPDATE order_payments SET pg_payment_id = ? WHERE order_id = ?");
  const paymentOf = new Map<number, string>();
  for (const event of events) {
    clock.set(event.at);
    if (event.kind === "approve") {
      const payment = payments.approve({ idempotencyKey: `order-${event.order.order_number}`, orderNumber: event.order.order_number, amount: event.order.paid_amount });
      linkPayment.run(payment.id, event.order.order_id);
      paymentOf.set(event.order.order_id, payment.id);
      continue;
    }
    // 시드의 승인 반품은 모두 카드로 낸 금액 안이라(옛 시드가 환불액을 카드 환불로 적었다) 결제사 거래에서 그대로 취소한다.
    // 카드 거래가 없거나 남은 금액보다 크면 포인트 몫을 적지 않은 시드라 잘못된 것이므로 바로 실패한다.
    const paymentId = paymentOf.get(event.refund.order_id);
    if (paymentId === undefined) throw new Error(`카드 결제가 없는 주문의 반품이 승인돼 있습니다: ${event.refund.request_no}`);
    payments.cancel(paymentId, { idempotencyKey: `return-${event.refund.request_no}`, amount: event.refund.refund_amount, reason: `반품 ${event.refund.request_no}` });
  }

  const parcels = new SqliteParcelRepository(db);
  const shipments = selectAll<ShipmentRow>(
    db,
    "SELECT o.order_number, s.courier_code, s.tracking_no, s.registered_at, s.delivered_at FROM shipments s JOIN orders o ON o.id = s.order_id ORDER BY s.registered_at, s.id",
  );
  for (const shipment of shipments) {
    parcels.insert({
      trackingNo: shipment.tracking_no,
      courierCode: shipment.courier_code,
      orderNumber: shipment.order_number,
      registeredAt: new Date(shipment.registered_at),
      deliveredAt: shipment.delivered_at === null ? null : new Date(shipment.delivered_at),
    });
  }

  // 알림 워커와 같은 규칙: 휴대폰이 있으면 알림톡을 보내고, 끝자리 0이라 실패하면 대기열 줄도 실패로 남긴다.
  const sent = selectAll<SentNotificationRow>(
    db,
    `SELECT q.id, q.type, q.payload, q.notification_id, q.sent_at, u.phone
       FROM notification_queue q JOIN users u ON u.id = q.user_id
      WHERE q.state = 'sent' AND q.sent_at >= ?
      ORDER BY q.sent_at, q.id`,
    new Date(baseDate.getTime() - RECENT_MESSAGE_DAYS * DAY_MS).toISOString(),
  );
  for (const row of sent) {
    if (row.phone === null || row.phone === "") continue; // 워커도 번호가 없으면 알림톡을 보내지 않는다
    clock.set(new Date(row.sent_at));
    const message = messaging.send(alimtalkFor(row.type, JSON.parse(row.payload), row.phone));
    if (message.result === "failed") markChannelFailed(row.id, row.notification_id, `알림톡 실패: ${String(message.failureReason)}`);
  }
}

function orderIdOf(event: SeedEvent): number {
  return event.kind === "approve" ? event.order.order_id : event.refund.order_id;
}
