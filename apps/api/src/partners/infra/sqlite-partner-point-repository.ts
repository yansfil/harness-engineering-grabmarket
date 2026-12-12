import type { Database } from "@grabmarket/db";
import { selectAll } from "../../shared/infra/rows.ts";
import type { PartnerPointRepository } from "../domain/partner-point.ts";

/** 제휴 포인트사의 잔액은 그랩마켓 포인트 잔액과 같은 값을 돌려준다(흉내). */
export class SqlitePartnerPointRepository implements PartnerPointRepository {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  balanceOf(userId: number): number {
    const [row] = selectAll<{ balance: number }>(this.#db, "SELECT balance FROM point_balances WHERE user_id = ?", userId);
    return row?.balance ?? 0;
  }
}
