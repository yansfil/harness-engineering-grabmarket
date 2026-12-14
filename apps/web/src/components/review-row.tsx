import type { Review } from "@grabmarket/contracts";
import { formatDate } from "../lib/format.ts";
import { Stars } from "./stars.tsx";

/**
 * 리뷰 한 줄. product는 상품 상세 리뷰 탭(작성자 이름과 구매 옵션), mine은 내 리뷰(상품 이름과 주문 번호).
 * 숨겨진 리뷰는 별점·본문·사진 없이 자리와 안내만 남는다. 남의 리뷰에는 신고, 내 리뷰에는 삭제를 보인다.
 */
export function ReviewRow({
  review,
  variant,
  onReport,
  onDelete,
}: {
  review: Review;
  variant: "product" | "mine";
  onReport?: (review: Review) => void;
  onDelete?: (review: Review) => void;
}) {
  const title = variant === "mine" ? review.productName : review.authorName;
  const option = variant === "mine" ? `주문 ${review.orderNumber} · ${review.quantity}개` : `${review.productName} · ${review.quantity}개`;
  const link = "text-xs-plus text-ink-3 underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink";
  return (
    <article className="border-t border-line py-4 first:border-t-0">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm leading-5">
        {review.status === "visible" && <Stars score={review.rating} />}
        <span className="font-bold text-ink">{title}</span>
        <time dateTime={review.createdAt} className="text-ink-3 tabular-nums">
          {formatDate(review.createdAt)}
        </time>
        <span className="rounded-sm bg-canvas px-1.5 py-0.5 text-xs font-bold text-ink-2">구매 확인</span>
        <span className="ml-auto">
          {review.status === "visible" && review.mine && onDelete !== undefined && (
            <button type="button" className={link} onClick={() => { onDelete(review); }}>
              삭제
            </button>
          )}
          {review.status === "visible" && !review.mine && onReport !== undefined && (review.reportedByMe ? (
            <span className="text-xs-plus text-ink-3">신고함</span>
          ) : (
            <button type="button" className={link} onClick={() => { onReport(review); }}>
              신고
            </button>
          ))}
        </span>
      </div>
      <p className="mt-1 text-xs-plus text-ink-3">{option}</p>
      {review.status === "hidden" ? (
        <p className="mt-2 rounded-md bg-canvas p-3 text-sm text-ink-3">신고가 접수되어 상담원이 가린 리뷰예요</p>
      ) : (
        <>
          <p className="mt-2 max-w-220 text-base leading-6 whitespace-pre-line text-ink">{review.body}</p>
          {review.photos.length > 0 && (
            <ul aria-label="리뷰 사진" className="mt-3 flex gap-2">
              {review.photos.map((photo) => (
                <li key={photo.id}>
                  <a href={photo.url} target="_blank" rel="noreferrer" aria-label="사진 크게 보기">
                    <img src={photo.url} alt="" loading="lazy" className="size-18 rounded-md border border-line bg-canvas object-cover" />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </article>
  );
}
