import type { ReportReason, ReviewReportState, ReviewResolution } from "@grabmarket/contracts";
import type { Database } from "@grabmarket/db";
import type { PhotoType } from "../../shared/domain/image.ts";
import { maskName } from "../../shared/domain/mask-name.ts";
import { selectAll } from "../../shared/infra/rows.ts";
import {
  type NewPhoto,
  type NewReview,
  type PurchasedLine,
  type RatingSummary,
  type Report,
  type ReportedReview,
  type ReportQueuePage,
  type Review,
  type ReviewListFilter,
  type ReviewPage,
  type ReviewRepository,
  type ReviewStatus,
  type StoredPhoto,
  summarizeRatings,
} from "../domain/review.ts";

interface ReviewRow {
  id: number;
  order_item_id: number;
  product_id: number;
  customer_id: number;
  rating: number;
  body: string;
  status: ReviewStatus;
  created_at: string;
  author_name: string;
  product_name: string;
  quantity: number;
  order_number: string;
  mine: number;
  reported_by_me: number;
}

interface LineRow {
  order_item_id: number;
  order_id: number;
  order_number: string;
  customer_id: number;
  product_id: number;
  product_name: string;
  image_path: string;
  quantity: number;
  delivered_at: string | null;
  review_id: number | null;
  review_rating: number | null;
  review_body: string | null;
}

/** ? 두 개: 보는 사람 id(mine), 보는 사람 id(reported_by_me). viewer가 없으면 NULL이라 둘 다 0이다. */
const REVIEW_SELECT = `
  SELECT r.id, r.order_item_id, r.product_id, r.customer_id, r.rating, r.body, r.status, r.created_at,
         u.name AS author_name, oi.product_name, oi.quantity, o.order_number,
         COALESCE(r.customer_id = ?, 0) AS mine,
         EXISTS (SELECT 1 FROM review_reports rp WHERE rp.review_id = r.id AND rp.reporter_id = ?) AS reported_by_me
    FROM reviews r
    JOIN users u ON u.id = r.customer_id
    JOIN order_items oi ON oi.id = r.order_item_id
    JOIN orders o ON o.id = oi.order_id`;

/** 배송 완료 시각: 택배사가 알려 준 시각, 없으면 주문이 배송 완료로 바뀐 시각. 반품 모듈과 같은 기준이다. */
const LINE_SELECT = `
  SELECT oi.id AS order_item_id, oi.order_id, o.order_number, o.customer_id, oi.product_id, oi.product_name,
         p.image_path, oi.quantity,
         CASE WHEN o.status = 'delivered' THEN COALESCE(s.delivered_at, o.updated_at) END AS delivered_at,
         r.id AS review_id, r.rating AS review_rating, r.body AS review_body
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
    JOIN products p ON p.id = oi.product_id
    LEFT JOIN shipments s ON s.order_id = o.id
    LEFT JOIN reviews r ON r.order_item_id = oi.id`;

const SORT_ORDER = {
  latest: "r.created_at DESC, r.id DESC",
  // 숨긴 리뷰는 점수가 나가지 않으므로 점수순에서는 맨 뒤로 보낸다.
  rating_desc: "(r.status = 'hidden'), r.rating DESC, r.created_at DESC, r.id DESC",
  rating_asc: "(r.status = 'hidden'), r.rating ASC, r.created_at DESC, r.id DESC",
} as const;

function toReview(row: ReviewRow, photoIds: number[]): Review {
  return {
    id: row.id,
    orderItemId: row.order_item_id,
    productId: row.product_id,
    customerId: row.customer_id,
    rating: row.rating,
    body: row.body,
    status: row.status,
    createdAt: new Date(row.created_at),
    authorName: maskName(row.author_name),
    productName: row.product_name,
    quantity: row.quantity,
    orderNumber: row.order_number,
    photoIds,
    mine: row.mine === 1,
    reportedByMe: row.reported_by_me === 1,
  };
}

function toLine(row: LineRow): PurchasedLine {
  return {
    orderItemId: row.order_item_id,
    orderId: row.order_id,
    orderNumber: row.order_number,
    customerId: row.customer_id,
    productId: row.product_id,
    productName: row.product_name,
    imageUrl: row.image_path,
    quantity: row.quantity,
    deliveredAt: row.delivered_at === null ? null : new Date(row.delivered_at),
    review: row.review_id === null || row.review_rating === null || row.review_body === null ? null : { id: row.review_id, rating: row.review_rating, body: row.review_body },
  };
}

export class SqliteReviewRepository implements ReviewRepository {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  findPurchasedLine(orderItemId: number): PurchasedLine | undefined {
    const row = selectAll<LineRow>(this.#db, `${LINE_SELECT} WHERE oi.id = ?`, orderItemId)[0];
    return row === undefined ? undefined : toLine(row);
  }

  listPurchasedLinesOfOrder(orderId: number, customerId: number): PurchasedLine[] | undefined {
    const rows = selectAll<LineRow>(this.#db, `${LINE_SELECT} WHERE oi.order_id = ? AND o.customer_id = ? ORDER BY oi.id`, orderId, customerId);
    return rows.length === 0 ? undefined : rows.map(toLine);
  }

  listUnreviewedDeliveredLines(customerId: number, since: Date): PurchasedLine[] {
    return selectAll<LineRow>(
      this.#db,
      `${LINE_SELECT}
        WHERE o.customer_id = ? AND o.status = 'delivered' AND r.id IS NULL AND COALESCE(s.delivered_at, o.updated_at) >= ?
        ORDER BY oi.id`,
      customerId,
      since.toISOString(),
    ).map(toLine);
  }

  productExists(productId: number): boolean {
    return selectAll(this.#db, "SELECT 1 FROM products WHERE id = ?", productId).length > 0;
  }

  insertReview(review: NewReview): number {
    const result = this.#db
      .prepare("INSERT INTO reviews (order_item_id, product_id, customer_id, rating, body, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(review.orderItemId, review.productId, review.customerId, review.rating, review.body, review.createdAt.toISOString());
    return Number(result.lastInsertRowid);
  }

  findReview(reviewId: number, viewerId: number | null): Review | undefined {
    const row = selectAll<ReviewRow>(this.#db, `${REVIEW_SELECT} WHERE r.id = ?`, viewerId, viewerId, reviewId)[0];
    if (row === undefined) return undefined;
    return toReview(row, this.#photoIds([row.id]).get(row.id) ?? []);
  }

  listProductReviews(productId: number, filter: ReviewListFilter, viewerId: number | null): ReviewPage {
    // 사진 리뷰만 볼 때는 숨긴 리뷰를 뺀다(숨긴 리뷰의 사진 여부는 나가지 않는다).
    const where = filter.photoOnly
      ? "r.product_id = ? AND r.status = 'visible' AND EXISTS (SELECT 1 FROM review_photos ph WHERE ph.review_id = r.id)"
      : "r.product_id = ?";
    const total = selectAll<{ n: number }>(this.#db, `SELECT COUNT(*) AS n FROM reviews r WHERE ${where}`, productId)[0]?.n ?? 0;
    const rows = selectAll<ReviewRow>(
      this.#db,
      `${REVIEW_SELECT} WHERE ${where} ORDER BY ${SORT_ORDER[filter.sort]} LIMIT ? OFFSET ?`,
      viewerId,
      viewerId,
      productId,
      filter.limit,
      filter.offset,
    );
    const photos = this.#photoIds(rows.map((row) => row.id));
    return { total, reviews: rows.map((row) => toReview(row, photos.get(row.id) ?? [])) };
  }

  listReviewsOf(customerId: number): Review[] {
    const rows = selectAll<ReviewRow>(this.#db, `${REVIEW_SELECT} WHERE r.customer_id = ? ORDER BY r.created_at DESC, r.id DESC`, customerId, customerId, customerId);
    const photos = this.#photoIds(rows.map((row) => row.id));
    return rows.map((row) => toReview(row, photos.get(row.id) ?? []));
  }

  summarize(productId: number): RatingSummary {
    const counts = new Map(
      selectAll<{ rating: number; n: number }>(
        this.#db,
        "SELECT rating, COUNT(*) AS n FROM reviews WHERE product_id = ? AND status = 'visible' GROUP BY rating",
        productId,
      ).map((row) => [row.rating, row.n]),
    );
    const photoCount =
      selectAll<{ n: number }>(
        this.#db,
        `SELECT COUNT(*) AS n FROM reviews r
          WHERE r.product_id = ? AND r.status = 'visible' AND EXISTS (SELECT 1 FROM review_photos ph WHERE ph.review_id = r.id)`,
        productId,
      )[0]?.n ?? 0;
    return summarizeRatings([5, 4, 3, 2, 1].map((rating) => counts.get(rating) ?? 0) as RatingSummary["distribution"], photoCount);
  }

  deleteReview(reviewId: number): void {
    this.#db.prepare("DELETE FROM reviews WHERE id = ?").run(reviewId);
  }

  setStatus(reviewId: number, status: ReviewStatus, by: number, at: Date): boolean {
    const result =
      status === "hidden"
        ? this.#db.prepare("UPDATE reviews SET status = 'hidden', hidden_by = ?, hidden_at = ? WHERE id = ? AND status = 'visible'").run(by, at.toISOString(), reviewId)
        : this.#db.prepare("UPDATE reviews SET status = 'visible', hidden_by = NULL, hidden_at = NULL WHERE id = ? AND status = 'hidden'").run(reviewId);
    return Number(result.changes) > 0;
  }

  findReport(reviewId: number, reporterId: number): Report | undefined {
    const row = selectAll<ReportRow>(this.#db, "SELECT id, review_id, reason, created_at FROM review_reports WHERE review_id = ? AND reporter_id = ?", reviewId, reporterId)[0];
    return row === undefined ? undefined : toReport(row);
  }

  insertReport(report: { reviewId: number; reporterId: number; reason: ReportReason; detail: string | null; createdAt: Date }): Report {
    const result = this.#db
      .prepare("INSERT INTO review_reports (review_id, reporter_id, reason, detail, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(report.reviewId, report.reporterId, report.reason, report.detail, report.createdAt.toISOString());
    return { id: Number(result.lastInsertRowid), reviewId: report.reviewId, reason: report.reason, createdAt: report.createdAt };
  }

  listReportQueue(state: ReviewReportState, offset: number, limit: number): ReportQueuePage {
    const where = QUEUE_WHERE[state];
    const total = selectAll<{ n: number }>(this.#db, `SELECT COUNT(*) AS n FROM reviews r WHERE ${where}`)[0]?.n ?? 0;
    const rows = selectAll<QueueRow>(this.#db, `${QUEUE_SELECT} WHERE ${where} ORDER BY ${QUEUE_ORDER[state]} LIMIT ? OFFSET ?`, limit, offset);
    return { total, rows: rows.map((row) => this.#toReported(row, state)) };
  }

  countReportQueue(): Record<ReviewReportState, number> {
    const count = (state: ReviewReportState): number => selectAll<{ n: number }>(this.#db, `SELECT COUNT(*) AS n FROM reviews r WHERE ${QUEUE_WHERE[state]}`)[0]?.n ?? 0;
    return { pending: count("pending"), done: count("done") };
  }

  resolveOpenReports(reviewId: number, resolution: ReviewResolution, by: number, at: Date): number {
    const result = this.#db
      .prepare("UPDATE review_reports SET resolution = ?, resolved_by = ?, resolved_at = ? WHERE review_id = ? AND resolved_at IS NULL")
      .run(resolution, by, at.toISOString(), reviewId);
    return Number(result.changes);
  }

  #toReported(row: QueueRow, state: ReviewReportState): ReportedReview {
    // 처리 대기는 아직 처리하지 않은 신고만, 처리함은 그 리뷰의 신고 전부를 센다.
    const onlyOpen = state === "pending" ? "AND resolved_at IS NULL" : "";
    const reasons = selectAll<{ reason: ReportReason; n: number; last: string }>(
      this.#db,
      `SELECT reason, COUNT(*) AS n, MAX(created_at) AS last FROM review_reports WHERE review_id = ? ${onlyOpen} GROUP BY reason ORDER BY n DESC, reason`,
      row.id,
    );
    const last = reasons.reduce((latest, reason) => (reason.last > latest ? reason.last : latest), "");
    if (last === "") throw new Error(`신고 처리 목록의 리뷰 ${String(row.id)}에 신고가 없습니다`);
    return {
      reviewId: row.id,
      status: row.status,
      rating: row.rating,
      body: row.body,
      authorName: maskName(row.author_name),
      createdAt: new Date(row.created_at),
      productId: row.product_id,
      productName: row.product_name,
      productImageUrl: row.image_path,
      orderedName: row.ordered_name,
      quantity: row.quantity,
      reportCount: reasons.reduce((sum, reason) => sum + reason.n, 0),
      reasons: reasons.map((reason) => ({ reason: reason.reason, count: reason.n })),
      lastReportedAt: new Date(last),
      resolution: state === "pending" ? null : this.#resolutionOf(row),
    };
  }

  /** 가려져 있으면 가린 기록, 보이면 마지막으로 신고를 닫은 기록 */
  #resolutionOf(row: QueueRow): ReportedReview["resolution"] {
    if (row.status === "hidden") {
      if (row.hidden_at === null || row.hidden_by_name === null) throw new Error(`가린 리뷰 ${String(row.id)}에 가린 사람 기록이 없습니다`);
      return { outcome: "hidden", at: new Date(row.hidden_at), byName: row.hidden_by_name };
    }
    const resolved = selectAll<{ resolution: ReviewResolution; resolved_at: string; by_name: string }>(
      this.#db,
      `SELECT rp.resolution, rp.resolved_at, u.name AS by_name FROM review_reports rp JOIN users u ON u.id = rp.resolved_by
        WHERE rp.review_id = ? AND rp.resolved_at IS NOT NULL ORDER BY rp.resolved_at DESC, rp.id DESC LIMIT 1`,
      row.id,
    )[0];
    if (resolved === undefined) throw new Error(`처리함의 리뷰 ${String(row.id)}에 처리 기록이 없습니다`);
    return { outcome: resolved.resolution, at: new Date(resolved.resolved_at), byName: resolved.by_name };
  }

  insertPhoto(photo: NewPhoto): number {
    const result = this.#db
      .prepare("INSERT INTO review_photos (customer_id, content_type, data, created_at) VALUES (?, ?, ?, ?)")
      .run(photo.customerId, photo.contentType, photo.data, photo.createdAt.toISOString());
    return Number(result.lastInsertRowid);
  }

  trimPendingPhotos(customerId: number, keep: number): void {
    this.#db
      .prepare(
        `DELETE FROM review_photos
          WHERE customer_id = ? AND review_id IS NULL
            AND id NOT IN (SELECT id FROM review_photos WHERE customer_id = ? AND review_id IS NULL ORDER BY created_at DESC, id DESC LIMIT ?)`,
      )
      .run(customerId, customerId, keep);
  }

  attachPhotos(customerId: number, reviewId: number, photoIds: number[]): boolean {
    const attach = this.#db.prepare("UPDATE review_photos SET review_id = ?, position = ? WHERE id = ? AND customer_id = ? AND review_id IS NULL");
    return photoIds.every((photoId, position) => Number(attach.run(reviewId, position, photoId, customerId).changes) === 1);
  }

  findPhoto(photoId: number): StoredPhoto | undefined {
    const row = selectAll<{ id: number; content_type: PhotoType; data: Uint8Array; review_status: ReviewStatus | null }>(
      this.#db,
      `SELECT ph.id, ph.content_type, ph.data, r.status AS review_status
         FROM review_photos ph LEFT JOIN reviews r ON r.id = ph.review_id WHERE ph.id = ?`,
      photoId,
    )[0];
    return row === undefined ? undefined : { id: row.id, contentType: row.content_type, data: row.data, reviewStatus: row.review_status };
  }

  /** 리뷰마다 붙은 사진 id를 사진 순서대로 */
  #photoIds(reviewIds: number[]): Map<number, number[]> {
    const grouped = new Map<number, number[]>();
    if (reviewIds.length === 0) return grouped;
    const rows = selectAll<{ id: number; review_id: number }>(
      this.#db,
      `SELECT id, review_id FROM review_photos WHERE review_id IN (${reviewIds.map(() => "?").join(", ")}) ORDER BY review_id, position, id`,
      ...reviewIds,
    );
    for (const row of rows) grouped.set(row.review_id, [...(grouped.get(row.review_id) ?? []), row.id]);
    return grouped;
  }
}

const HAS_OPEN_REPORT = "EXISTS (SELECT 1 FROM review_reports rp WHERE rp.review_id = r.id AND rp.resolved_at IS NULL)";
const HAS_REPORT = "EXISTS (SELECT 1 FROM review_reports rp WHERE rp.review_id = r.id)";

const QUEUE_WHERE: Record<ReviewReportState, string> = {
  pending: `r.status = 'visible' AND ${HAS_OPEN_REPORT}`,
  done: `${HAS_REPORT} AND NOT (r.status = 'visible' AND ${HAS_OPEN_REPORT})`,
};

const QUEUE_ORDER: Record<ReviewReportState, string> = {
  pending: "(SELECT MAX(rp.created_at) FROM review_reports rp WHERE rp.review_id = r.id AND rp.resolved_at IS NULL) DESC, r.id DESC",
  done: "COALESCE(r.hidden_at, (SELECT MAX(rp.resolved_at) FROM review_reports rp WHERE rp.review_id = r.id)) DESC, r.id DESC",
};

const QUEUE_SELECT = `
  SELECT r.id, r.status, r.rating, r.body, r.created_at, r.hidden_at, u.name AS author_name, hb.name AS hidden_by_name,
         r.product_id, p.name AS product_name, p.image_path, oi.product_name AS ordered_name, oi.quantity
    FROM reviews r
    JOIN users u ON u.id = r.customer_id
    LEFT JOIN users hb ON hb.id = r.hidden_by
    JOIN order_items oi ON oi.id = r.order_item_id
    JOIN products p ON p.id = r.product_id`;

interface QueueRow {
  id: number;
  status: ReviewStatus;
  rating: number;
  body: string;
  created_at: string;
  hidden_at: string | null;
  author_name: string;
  hidden_by_name: string | null;
  product_id: number;
  product_name: string;
  image_path: string;
  ordered_name: string;
  quantity: number;
}

interface ReportRow {
  id: number;
  review_id: number;
  reason: ReportReason;
  created_at: string;
}

function toReport(row: ReportRow): Report {
  return { id: row.id, reviewId: row.review_id, reason: row.reason, createdAt: new Date(row.created_at) };
}
