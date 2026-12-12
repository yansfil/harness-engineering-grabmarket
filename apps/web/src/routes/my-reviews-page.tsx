import type { Review, ReviewTarget } from "@grabmarket/contracts";
import { useState } from "react";
import { type LoaderFunctionArgs, useLoaderData, useRevalidator } from "react-router";
import { callApi } from "../api/client.ts";
import { Button, LinkButton } from "../components/button.tsx";
import { Loaded } from "../components/loaded.tsx";
import { Page } from "../components/page.tsx";
import { DeleteReviewDialog } from "../components/review-dialogs.tsx";
import { ReviewRow } from "../components/review-row.tsx";
import { ReviewWriteDialog } from "../components/review-write-dialog.tsx";
import { Bone, EmptyState } from "../components/states.tsx";
import { formatMonthDay } from "../lib/format.ts";
import { streamed } from "../lib/streamed.ts";

export function myReviewsLoader(_args?: LoaderFunctionArgs) {
  return { result: streamed(callApi("listMyReviews")) };
}

/** 내 리뷰: 지금 쓸 수 있는 주문 상품과 내가 쓴 리뷰. */
export function MyReviewsPage() {
  const { result } = useLoaderData<typeof myReviewsLoader>();
  return (
    <Page>
      <h1 className="text-xl leading-8 font-extrabold text-ink">내 리뷰</h1>
      <Loaded
        resolve={result}
        failure="내 리뷰를 불러오지 못했어요"
        skeleton={
          <div aria-hidden="true" className="mt-4 flex flex-col gap-3">
            <Bone className="h-6 w-48" />
            <Bone className="h-32 w-full" />
            <Bone className="h-6 w-32" />
            <Bone className="h-40 w-full" />
          </div>
        }
      >
        {(data) => <MyReviews writable={data.writable} written={data.written} />}
      </Loaded>
    </Page>
  );
}

function MyReviews({ writable, written }: { writable: ReviewTarget[]; written: Review[] }) {
  const revalidator = useRevalidator();
  const [writing, setWriting] = useState<ReviewTarget | null>(null);
  const [deleting, setDeleting] = useState<Review | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const done = (text: string) => {
    setWriting(null);
    setDeleting(null);
    setNotice(text);
    void revalidator.revalidate();
  };
  return (
    <>
      {notice !== null && (
        <p role="status" className="mt-3 rounded-sm bg-status-delivered-bg px-3 py-2 text-xs-plus font-semibold text-status-delivered-text">
          {notice}
        </p>
      )}
      <h2 className="mt-4 flex items-baseline gap-2 text-base font-extrabold text-ink">
        쓸 수 있는 리뷰 {writable.length}
        <span className="text-xs-plus font-medium text-ink-3">배송 완료 후 30일 안에 쓸 수 있어요</span>
      </h2>
      <section aria-label="쓸 수 있는 리뷰" className="mt-2 rounded-md border border-line bg-ground">
        {writable.length === 0 ? (
          <EmptyState title="지금 쓸 수 있는 리뷰가 없어요" hint="배송이 끝난 상품은 여기에서 바로 리뷰를 쓸 수 있어요">
            <LinkButton to="/orders" variant="secondary">
              내 주문 보기
            </LinkButton>
          </EmptyState>
        ) : (
          <ul>
            {writable.map((target) => (
              <li key={target.orderItemId} className="flex items-center gap-4 border-b border-line px-4 py-4 last:border-b-0 md:px-6">
                <img src={target.imageUrl} alt="" loading="lazy" className="size-14 shrink-0 rounded-sm bg-canvas object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-bold text-ink">{target.productName}</p>
                  <p className="text-xs-plus text-ink-3 tabular-nums">
                    주문 {target.orderNumber}
                    {target.deliveredAt !== null && ` · ${formatMonthDay(target.deliveredAt)} 배송 완료`}
                    {target.writableUntil !== null && ` · ${formatMonthDay(target.writableUntil)}까지`}
                  </p>
                </div>
                <Button
                  size="sm"
                  className="h-10 shrink-0"
                  onClick={() => {
                    setWriting(target);
                  }}
                >
                  리뷰 쓰기
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <h2 className="mt-8 text-base font-extrabold text-ink">쓴 리뷰 {written.length}</h2>
      <section aria-label="쓴 리뷰" className="mt-2 rounded-md border border-line bg-ground px-4 md:px-6">
        {written.length === 0 ? (
          <EmptyState title="아직 쓴 리뷰가 없어요" hint="받아 본 상품의 후기를 남겨 보세요" />
        ) : (
          written.map((review) => <ReviewRow key={review.id} review={review} variant="mine" onDelete={setDeleting} />)
        )}
      </section>

      {writing !== null && (
        <ReviewWriteDialog
          target={writing}
          onClose={() => {
            setWriting(null);
          }}
          onDone={() => {
            done("리뷰를 올렸어요.");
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
            done("리뷰를 지웠어요.");
          }}
        />
      )}
    </>
  );
}
