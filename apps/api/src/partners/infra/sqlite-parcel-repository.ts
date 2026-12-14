import type { Database } from "@grabmarket/db";
import { likeContains, selectAll } from "../../shared/infra/rows.ts";
import type { Parcel, ParcelRepository, ParcelSearch } from "../domain/parcel.ts";

interface ParcelRow {
  tracking_no: string;
  courier_code: string;
  order_number: string;
  registered_at: string;
  delivered_at: string | null;
}

function toParcel(row: ParcelRow): Parcel {
  return {
    trackingNo: row.tracking_no,
    courierCode: row.courier_code,
    orderNumber: row.order_number,
    registeredAt: new Date(row.registered_at),
    deliveredAt: row.delivered_at === null ? null : new Date(row.delivered_at),
  };
}

export class SqliteParcelRepository implements ParcelRepository {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  find(trackingNo: string): Parcel | undefined {
    const [row] = selectAll<ParcelRow>(this.#db, "SELECT * FROM partner_parcels WHERE tracking_no = ?", trackingNo);
    return row === undefined ? undefined : toParcel(row);
  }

  insert(parcel: Parcel): void {
    this.#db
      .prepare("INSERT INTO partner_parcels (tracking_no, courier_code, order_number, registered_at, delivered_at) VALUES (?, ?, ?, ?, ?)")
      .run(parcel.trackingNo, parcel.courierCode, parcel.orderNumber, parcel.registeredAt.toISOString(), parcel.deliveredAt === null ? null : parcel.deliveredAt.toISOString());
  }

  search(search: ParcelSearch): Parcel[] {
    const pattern = search.text === null ? null : likeContains(search.text);
    const rows =
      pattern === null
        ? selectAll<ParcelRow>(this.#db, `SELECT * FROM partner_parcels ORDER BY registered_at DESC, rowid DESC LIMIT ${String(search.limit)}`)
        : selectAll<ParcelRow>(
            this.#db,
            `SELECT * FROM partner_parcels WHERE tracking_no LIKE ? ESCAPE '\\' OR order_number LIKE ? ESCAPE '\\' ORDER BY registered_at DESC, rowid DESC LIMIT ${String(search.limit)}`,
            pattern,
            pattern,
          );
    return rows.map(toParcel);
  }

  listForOrder(orderNumber: string): Parcel[] {
    return selectAll<ParcelRow>(this.#db, "SELECT * FROM partner_parcels WHERE order_number = ? ORDER BY registered_at DESC, rowid DESC", orderNumber).map(toParcel);
  }

  count(): number {
    const [row] = selectAll<{ n: number }>(this.#db, "SELECT COUNT(*) AS n FROM partner_parcels");
    return row?.n ?? 0;
  }
}
