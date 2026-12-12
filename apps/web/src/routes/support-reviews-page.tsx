import { REPORT_REASON_LABELS, type ReportedReview, type ReviewReportQueueResponse, type ReviewReportState } from "@grabmarket/contracts";
import { useState } from "react";
import { Link, type LoaderFunctionArgs, useLoaderData, useRevalidator, useSearchParams } from "react-router";
import { callApi } from "../api/client.ts";
import { Button } from "../components/button.tsx";
import { Loaded } from "../components/loaded.tsx";
import { Pager } from "../components/pager.tsx";
import { Stars } from "../components/stars.tsx";
import { Bone, EmptyState } from "../components/states.tsx";
import { formatDate, formatShortTime } from "../lib/format.ts";
import { streamed } from "../lib/streamed.ts";

function stateOf(params: URLSearchParams): ReviewReportState {
  return params.get("state") === "done" ? "done" : "pending";
}

export function supportReviewsLoader({ request }: LoaderFunctionArgs) {
  const params = new URL(request.url).searchParams;
  const page = Number(params.get("page") ?? "1");
  return { result: streamed(callApi("listReviewReports", { query: { state: stateOf(params), page: Number.isInteger(page) && page > 0 ? page : 1 } })) };
}

/** 리뷰 신고 처리: 처리 대기와 처리함. 가리면 평점에서 빠지고, 그대로 두면 신고만 닫힌다. 가린 리뷰는 되살릴 수 있다. */
export function SupportReviewsPage() {
  const { result } = useLoaderData<typeof supportReviewsLoader>();
  return (
    <Loaded
      resolve={result}
      failure="리뷰 신고를 불러오지 못했어요"
      skeleton={
        <div aria-hidden="true" className="flex flex-col gap-3">
          <Bone className="h-10 w-80" />
          <Bone className="h-120 w-full" />
        </div>
      }
    >
      {(queue) => <ReportQueue queue={queue} />}
    </Loaded>
  );
}

function ReportQueue({ queue }: { queue: ReviewReportQueueResponse }) {
  const [params] = useSearchParams();
  const state = stateOf(params);
  const tabs: { value: ReviewReportState; label: string }[] = [
    { value: "pending", label: `처리 대기 ${queue.counts.pending.toLocaleString("ko-KR")}` },
    { value: "done", label: `처리함 ${queue.counts.done.toLocaleString("ko-KR")}` },
  ];
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-2 text-xl leading-8 font-extrabold text-ink">리뷰 신고</h1>
        <nav aria-label="처리 상태" className="flex overflow-hidden rounded-md border border-ink">
          {tabs.map((tab) => (
            <Link
              key={tab.value}
              to={tab.value === "pending" ? "/support/reviews" : "/support/reviews?state=done"}
              aria-current={state === tab.value ? "page" : undefined}
              className={`flex h-9.5 items-center border-l border-line px-4 text-sm font-bold whitespace-nowrap first:border-l-0 ${state === tab.value ? "bg-ink text-on-dark" : "bg-ground text-ink-2"}`}
            >
              {tab.label}
            </Link>
          ))}
        </nav>
        <p className="text-xs-plus text-ink-3 md:ml-auto">가리면 상품 평점에서 빠지고, 고객에게는 「상담원이 가린 리뷰」로 보여요</p>
      </div>
      <div className="mt-4 rounded-md border border-line bg-ground">
        {queue.rows.length === 0 ? (
          <EmptyState title={state === "pending" ? "처리할 신고가 없어요" : "아직 처리한 신고가 없어요"} />
        ) : (
          <ul>
            {queue.rows.map((row) => (
              <ReportRow key={row.review.id} row={row} />
            ))}
          </ul>
        )}
      </div>
      <Pager
        page={queue.page}
        pageSize={queue.pageSize}
        total={queue.total}
        hrefFor={(page) => `/support/reviews?${new URLSearchParams({ ...(state === "done" ? { state } : {}), page: String(page) }).toString()}`}
      />
    </>
  );
}

const OUTCOME_TEXT = { kept: "그대로 둠", hidden: "가림" } as const;

function ReportRow({ row }: { row: ReportedReview }) {
  const revalidator = useRevalidator();
  const [busy, setBusy] = useState<"keep" | "hide" | "unhide" | null>(null);
  const [failed, setFailed] = useState(false);
  const { review, product, reports, resolution } = row;

  async function act(action: "keep" | "hide" | "unhide") {
    setBusy(action);
    setFailed(false);
    try {
      const params = { params: { reviewId: review.id } };
      if (action === "keep") await callApi("keepReview", params);
      else if (action === "hide") await callApi("hideReview", params);
      else await callApi("unhideReview", params);
      await revalidator.revalidate();
    } catch (error) {
      console.warn("신고를 처리하지 못했습니다", error);
      setFailed(true);
    } finally {
      setBusy(null);
    }
  }

  return (
    <li className="grid gap-4 border-t border-line px-4 py-5 first:border-t-0 md:grid-cols-[13rem_minmax(0,1fr)_19rem] md:items-center md:px-6">
      <div className="flex items-center gap-3">
        <img src={product.imageUrl} alt="" className="size-12 shrink-0 rounded-sm border border-line object-cover" />
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-ink">{product.name}</p>
          <p className="text-xs text-ink-3">
            평점 {product.rating === null ? "없음" : product.rating.toFixed(1)} · 리뷰 {product.reviewCount.toLocaleString("ko-KR")}
          </p>
        </div>
      </div>
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <Stars score={review.rating} />
          <b className="font-bold text-ink">{review.authorName}</b>
          <time dateTime={review.createdAt} className="text-ink-3 tabular-nums">
            {formatDate(review.createdAt)}
          </time>
          <span className="rounded-sm bg-canvas px-1.5 py-0.5 text-xs font-bold text-ink-2">구매 확인</span>
          {review.status === "hidden" && <span className="rounded-sm bg-soldout-bg px-1.5 py-0.5 text-xs font-bold text-soldout-text">가려짐</span>}
        </p>
        <p className="mt-1 text-xs-plus text-ink-3">
          {review.productName} · {review.quantity}개
        </p>
        <p className="mt-1.5 text-base leading-6 whitespace-pre-line text-ink">{review.body}</p>
      </div>
      <div>
        <p className="text-sm font-extrabold text-ink">신고 {reports.count}건</p>
        <ul className="mt-1.5 flex flex-wrap gap-1.5">
          {reports.reasons.map((reason) => (
            <li key={reason.reason} className="rounded-sm bg-danger-soft px-1.5 py-0.5 text-xs font-bold text-danger">
              {REPORT_REASON_LABELS[reason.reason]}
              {reason.count > 1 && ` ${String(reason.count)}`}
            </li>
          ))}
        </ul>
        <p className="mt-1.5 text-xs-plus text-ink-3 tabular-nums">마지막 신고 {formatShortTime(reports.lastReportedAt)}</p>
        {resolution !== null && (
          <p className="mt-1 text-xs-plus text-ink-2">
            {OUTCOME_TEXT[resolution.outcome]} · {resolution.byName} · {formatShortTime(resolution.at)}
            {resolution.outcome === "hidden" && review.status === "visible" && " · 되살림"}
          </p>
        )}
        {failed && (
          <p role="alert" className="mt-1.5 text-xs font-semibold text-danger">
            처리하지 못했어요. 다시 시도해 주세요
          </p>
        )}
        <div className="mt-3 flex gap-2">
          {resolution === null ? (
            <>
              <Button variant="secondary" size="sm" disabled={busy !== null} onClick={() => void act("keep")} className="h-10 flex-1">
                {busy === "keep" ? "처리하는 중" : "그대로 두기"}
              </Button>
              <Button size="sm" disabled={busy !== null} onClick={() => void act("hide")} className="h-10 flex-1">
                {busy === "hide" ? "가리는 중" : "가리기"}
              </Button>
            </>
          ) : review.status === "hidden" ? (
            <Button variant="secondary" size="sm" disabled={busy !== null} onClick={() => void act("unhide")} className="h-10 flex-1">
              {busy === "unhide" ? "되살리는 중" : "되살리기"}
            </Button>
          ) : (
            <Button variant="secondary" size="sm" disabled={busy !== null} onClick={() => void act("hide")} className="h-10 flex-1">
              {busy === "hide" ? "가리는 중" : "가리기"}
            </Button>
          )}
        </div>
      </div>
    </li>
  );
}
