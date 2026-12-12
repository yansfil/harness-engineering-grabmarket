import { REVIEW_SORT_LABELS, type RatingSummary, type Review, ReviewSortSchema } from "@grabmarket/contracts";
import { useState } from "react";
import { Button } from "./button.tsx";
import { Checkbox } from "./checkbox.tsx";
import { DeleteReviewDialog, ReportDialog } from "./review-dialogs.tsx";
import { ReviewRow } from "./review-row.tsx";
import { FailureState } from "./states.tsx";
import { Stars } from "./stars.tsx";
import type { useProductReviews } from "./use-product-reviews.ts";

const SORTS = ReviewSortSchema.options;
type Reviews = ReturnType<typeof useProductReviews>;

/** 상품 상세의 리뷰 탭: 평점 요약, 정렬과 사진 리뷰만, 리뷰 목록과 더 보기. */
export function ReviewsPanel({ reviews }: { reviews: Reviews }) {
  const { state } = reviews;
  if (state.status === "error") return <FailureState title="리뷰를 불러오지 못했어요" hint={state.message} onRetry={reviews.refresh} />;
  if (state.status === "loading") return <p role="status" className="py-16 text-center text-sm text-ink-3">리뷰를 불러오는 중이에요</p>;
  const { summary, reviews: rows, total } = state.data;
  const filtered = state.query.photoOnly;
  return (
    <div className="mx-auto max-w-250">
      {summary.count === 0 && !filtered && rows.length === 0 ? <NoReviews /> : <RatingBox summary={summary} />}
      {(summary.count > 0 || rows.length > 0 || filtered) && (
        <ReviewList reviews={reviews} rows={rows} total={total} />
      )}
    </div>
  );
}

function NoReviews() {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-14 text-center">
      <h2 className="text-lg font-extrabold text-ink">아직 등록된 리뷰가 없어요</h2>
      <p className="text-sm text-ink-2">배송이 끝난 주문에서 첫 리뷰를 남겨 보세요.</p>
    </div>
  );
}

function RatingBox({ summary }: { summary: RatingSummary }) {
  const peak = summary.count;
  return (
    <section aria-label="평점 요약" className="grid gap-6 rounded-md border border-line p-6 md:grid-cols-[minmax(0,17.5rem)_minmax(0,22.5rem)_minmax(0,1fr)] md:items-center md:gap-8">
      <div>
        {summary.average === null ? (
          <p className="text-sm text-ink-2">평점은 보이는 리뷰가 생기면 나와요</p>
        ) : (
          <>
            <p className="flex items-baseline gap-2">
              <span className="text-display leading-14 font-extrabold tracking-tight tabular-nums text-ink">{summary.average.toFixed(1)}</span>
              <span className="text-sm text-ink-3">/ 5</span>
            </p>
            <div className="mt-2">
              <Stars score={Math.round(summary.average)} size="m" />
            </div>
          </>
        )}
        <p className="mt-2 text-sm text-ink-2">
          리뷰 {summary.count.toLocaleString("ko-KR")}개 · 사진 리뷰 {summary.photoCount.toLocaleString("ko-KR")}개
        </p>
      </div>
      <ul aria-label="점수별 개수" className="flex flex-col gap-2">
        {summary.distribution.map((count, index) => (
          <li key={index} className="grid grid-cols-[1.75rem_1fr_2.5rem] items-center gap-2 text-xs-plus text-ink-2 tabular-nums">
            <span>{5 - index}점</span>
            <span className="h-2 rounded-sm bg-line">
              <span className="block h-2 rounded-sm bg-ink" style={{ width: `${peak === 0 ? 0 : Math.max(count === 0 ? 0 : 1, Math.round((count / peak) * 100))}%` }} />
            </span>
            <span>{count.toLocaleString("ko-KR")}</span>
          </li>
        ))}
      </ul>
      <p className="text-sm leading-5.5 text-ink-2 md:border-l md:border-line md:pl-6">
        리뷰는 배송이 끝난 주문에서만 쓸 수 있어요.
        <br />
        내 주문 → 주문 상세에서 상품마다 <b className="text-ink">리뷰 쓰기</b>를 눌러 주세요.
        <br />
        신고가 들어온 리뷰는 상담원이 확인한 뒤 가려요.
      </p>
    </section>
  );
}

function ReviewList({ reviews, rows, total }: { reviews: Reviews; rows: Review[]; total: number }) {
  const [reporting, setReporting] = useState<Review | null>(null);
  const [deleting, setDeleting] = useState<Review | null>(null);
  const { state } = reviews;
  if (state.status !== "ready") return null;
  const { query, busy } = state;
  const remaining = total - rows.length;
  return (
    <section aria-label="리뷰 목록" className="mt-4 rounded-md border border-line px-6 pb-2">
      <div className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-1 border-b border-line">
        <div role="group" aria-label="정렬" className="flex gap-4">
          {SORTS.map((sort) => (
            <button
              key={sort}
              type="button"
              aria-pressed={sort === query.sort}
              onClick={() => {
                reviews.change({ sort });
              }}
              className={`text-sm ${sort === query.sort ? "font-extrabold text-ink" : "font-semibold text-ink-3"}`}
            >
              {REVIEW_SORT_LABELS[sort]}
            </button>
          ))}
        </div>
        <div className="ml-auto">
          <Checkbox
            checked={query.photoOnly}
            label="사진 리뷰만"
            visibleLabel
            onChange={(photoOnly) => {
              reviews.change({ photoOnly });
            }}
          />
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="py-12 text-center text-sm text-ink-2">조건에 맞는 리뷰가 없어요</p>
      ) : (
        <div aria-busy={busy} className={busy ? "opacity-60" : ""}>
          {rows.map((review) => (
            <ReviewRow key={review.id} review={review} variant="product" onReport={setReporting} onDelete={setDeleting} />
          ))}
        </div>
      )}
      {remaining > 0 && (
        <div className="flex justify-center py-4">
          <Button variant="secondary" disabled={busy} onClick={reviews.showMore}>
            리뷰 더 보기 ({remaining.toLocaleString("ko-KR")})
          </Button>
        </div>
      )}
      {reporting !== null && (
        <ReportDialog
          review={reporting}
          onClose={() => {
            setReporting(null);
          }}
          onDone={() => {
            setReporting(null);
            reviews.refresh();
          }}
        />
      )}
      {deleting !== null && (
        <DeleteReviewDialog
          review={deleting}
          onClose={() => {
            setDeleting(null);
          }}
          onDone={() => {
            setDeleting(null);
            reviews.refresh();
          }}
        />
      )}
    </section>
  );
}
