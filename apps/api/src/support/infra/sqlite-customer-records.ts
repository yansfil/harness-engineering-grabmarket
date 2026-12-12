import type { Database } from "@grabmarket/db";
import { selectAll } from "../../shared/infra/rows.ts";
import type { CustomerOrder, CustomerOrderRow, CustomerProfile, CustomerRecords, OrderStatus } from "../domain/customer-records.ts";

interface OrderRow {
  id: number;
  order_number: string;
  status: OrderStatus;
  created_at: string;
  subtotal: number;
  shipping_fee: number;
  total: number;
  coupon_discount: number | null;
  point_used: number | null;
  paid_amount: number | null;
  refunded_amount: number | null;
  refunded_points: number | null;
}

/** 상담원이 읽는 고객 · 주문 기록. 결제 내역(쿠폰 · 포인트 · 환불)은 주문서가 남긴 order_payments에서 읽는다. */
export class SqliteCustomerRecords implements CustomerRecords {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  findCustomer(customerId: number): CustomerProfile | undefined {
    const row = selectAll<{ id: number; name: string; email: string; phone: string | null; address: string | null; created_at: string; order_count: number }>(
      this.#db,
      `SELECT u.id, u.name, u.email, u.phone, u.address, u.created_at, (SELECT COUNT(*) FROM orders o WHERE o.customer_id = u.id) AS order_count
         FROM users u WHERE u.id = ? AND u.role = 'customer'`,
      customerId,
    )[0];
    if (row === undefined) return undefined;
    return { id: row.id, name: row.name, email: row.email, phone: row.phone, address: row.address, joinedAt: new Date(row.created_at), orderCount: row.order_count };
  }

  findOrderOf(customerId: number, orderId: number): CustomerOrder | undefined {
    const row = selectAll<OrderRow>(
      this.#db,
      `SELECT o.id, o.order_number, o.status, o.created_at, o.subtotal, o.shipping_fee, o.total,
              p.coupon_discount, p.point_used, p.paid_amount, p.refunded_amount, p.refunded_points
         FROM orders o LEFT JOIN order_payments p ON p.order_id = o.id
        WHERE o.id = ? AND o.customer_id = ?`,
      orderId,
      customerId,
    )[0];
    if (row === undefined) return undefined;
    const items = selectAll<{ product_name: string; quantity: number; line_total: number }>(
      this.#db,
      "SELECT product_name, quantity, line_total FROM order_items WHERE order_id = ? ORDER BY id",
      row.id,
    );
    const couponDiscount = row.coupon_discount ?? 0;
    const pointUsed = row.point_used ?? 0;
    return {
      id: row.id,
      orderNumber: row.order_number,
      status: row.status,
      createdAt: new Date(row.created_at),
      items: items.map((item) => ({ productName: item.product_name, quantity: item.quantity, lineTotal: item.line_total })),
      subtotal: row.subtotal,
      shippingFee: row.shipping_fee,
      couponDiscount,
      pointUsed,
      // 주문서를 거치지 않은 주문(결제 줄이 없음)은 주문 금액 전체를 결제한 것이다.
      paidAmount: row.paid_amount ?? row.total - couponDiscount - pointUsed,
      refundedAmount: (row.refunded_amount ?? 0) + (row.refunded_points ?? 0),
    };
  }

  recentOrders(customerId: number, limit: number): CustomerOrderRow[] {
    return selectAll<{ id: number; order_number: string; status: OrderStatus; total: number; created_at: string; first_item_name: string; item_count: number }>(
      this.#db,
      `SELECT o.id, o.order_number, o.status, o.total, o.created_at,
              (SELECT i.product_name FROM order_items i WHERE i.order_id = o.id ORDER BY i.id LIMIT 1) AS first_item_name,
              (SELECT COUNT(*) FROM order_items i WHERE i.order_id = o.id) AS item_count
         FROM orders o WHERE o.customer_id = ? ORDER BY o.created_at DESC, o.id DESC LIMIT ?`,
      customerId,
      limit,
    ).map((row) => ({
      id: row.id,
      orderNumber: row.order_number,
      status: row.status,
      total: row.total,
      createdAt: new Date(row.created_at),
      firstItemName: row.first_item_name,
      itemCount: row.item_count,
    }));
  }
}
