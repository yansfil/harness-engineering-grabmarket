// npm run inquiries:simulate: 몇 분마다 새 1:1 문의를 만든다. Ctrl+C로 멈춘다.
// 개발·테스트용 옵션: --interval-ms=<고정 간격(ms)> --max-inquiries=<이 개수만큼 만들고 끝냄>
import { openDatabase } from "@grabmarket/db";
import { systemClock } from "@grabmarket/shared";
import { composeServices } from "../src/composition.ts";
import { loadConfig } from "../src/config.ts";
import { InquirySimulator, type SimulatedOrder } from "../src/seed/inquiry-simulator.ts";
import { Prng } from "../src/seed/prng.ts";
import type { SessionUser } from "../src/shared/domain/session-user.ts";

/** 문의를 걸 주문은 최근 주문에서 고른다 */
const RECENT_ORDERS = 1_000;

function option(name: string): number | undefined {
  const argument = process.argv.find((candidate) => candidate.startsWith(`--${name}=`));
  if (argument === undefined) return undefined;
  const value = Number(argument.slice(name.length + 3));
  if (!Number.isInteger(value) || value < 0) throw new RangeError(`--${name}은 0 이상의 정수여야 합니다`);
  return value;
}

const fixedIntervalMs = option("interval-ms");
const maxInquiries = option("max-inquiries");
const prng = new Prng(1_211);
const db = openDatabase(loadConfig().databasePath);
const services = composeServices({ db, clock: systemClock });
const customers = db.prepare("SELECT id, email, name, role, phone, address FROM users WHERE role = 'customer' ORDER BY id").all() as unknown as SessionUser[];
const orders = db
  .prepare(
    `SELECT o.id, o.customer_id AS customerId, o.status,
            (SELECT i.product_name FROM order_items i WHERE i.order_id = o.id ORDER BY i.id LIMIT 1) AS firstItem
       FROM orders o ORDER BY o.id DESC LIMIT ?`,
  )
  .all(RECENT_ORDERS) as unknown as SimulatedOrder[];
const productNames = (db.prepare("SELECT name FROM products ORDER BY id").all() as { name: string }[]).map((row) => row.name);
const simulator = new InquirySimulator(services.support, customers, orders, productNames, prng, systemClock);

let asked = 0;
let timer: NodeJS.Timeout | undefined;

function stop(code: number): void {
  if (timer !== undefined) clearTimeout(timer);
  db.close();
  console.log(`멈췄습니다. 새로 들어온 문의 ${asked}건`);
  process.exit(code);
}

function tick(): void {
  const inquiry = simulator.askOne();
  if (inquiry === undefined) {
    console.error("문의를 남길 고객 · 주문 · 상품이 없습니다. npm run db:reset으로 시드를 다시 채워 주세요.");
    stop(1);
    return;
  }
  asked += 1;
  console.log(`새 문의 #${inquiry.id} [${inquiry.category}] ${inquiry.title}`);
  if (maxInquiries !== undefined && asked >= maxInquiries) {
    stop(0);
    return;
  }
  timer = setTimeout(tick, fixedIntervalMs ?? prng.int(60_000, 180_000));
}

process.on("SIGINT", () => {
  stop(0);
});
process.on("SIGTERM", () => {
  stop(0);
});
console.log("문의를 흘려 보냅니다. 멈추려면 Ctrl+C");
tick();
