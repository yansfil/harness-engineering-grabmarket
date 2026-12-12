import { REVIEW_BODY_MAX, REVIEW_BODY_MIN, REVIEW_PHOTO_MAX_COUNT, type ReviewTarget } from "@grabmarket/contracts";
import { useEffect, useEffectEvent, useState } from "react";
import { callApi, isApiError } from "../api/client.ts";
import { formatMonthDay } from "../lib/format.ts";
import { Button } from "./button.tsx";
import { Icon } from "./icon.tsx";
import { PhotoSlots, usePhotoAttach } from "./photo-attach.tsx";
import { RATING_WORDS, StarInput } from "./stars.tsx";

/** 리뷰 쓰기 창. 별점, 본문(10자 이상), 사진(3장까지)을 받아 올린다. */
export function ReviewWriteDialog({ target, onClose, onDone }: { target: ReviewTarget; onClose: () => void; onDone: () => void }) {
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const attach = usePhotoAttach(async (photo) => (await callApi("uploadReviewPhoto", { body: photo })).photo.id, setError);
  // 서버의 검사(zod 길이)와 같은 방식으로 센다.
  const length = body.trim().length;
  const ready = rating > 0 && length >= REVIEW_BODY_MIN && length <= REVIEW_BODY_MAX && !attach.uploading && !busy;
  const close = useEffectEvent(onClose);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") close();
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await callApi("createReview", {
        body: { orderItemId: target.orderItemId, rating, body, photoIds: attach.ids },
      });
      onDone();
    } catch (failure) {
      setError(isApiError(failure) ? failure.message : "리뷰를 올리지 못했어요. 잠시 뒤 다시 시도해 주세요.");
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-scrim md:items-center md:p-4" role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="review-write-title"
        className="flex max-h-full w-full max-w-140 flex-col overflow-hidden rounded-t-md border border-layer-edge bg-ground md:rounded-md"
      >
        <div className="flex h-16 shrink-0 items-center border-b border-line px-6">
          <h2 id="review-write-title" className="text-lg font-extrabold text-ink">
            리뷰 쓰기
          </h2>
          <button type="button" aria-label="닫기" onClick={onClose} className="ml-auto rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">
            <Icon name="close" className="size-6" />
          </button>
        </div>
        <div className="overflow-y-auto p-6">
          <div className="flex items-center gap-3">
            <img src={target.imageUrl} alt="" className="size-12 rounded-md bg-canvas object-cover" />
            <div className="min-w-0">
              <p className="truncate font-bold text-ink">{target.productName}</p>
              <p className="text-xs-plus text-ink-3">
                주문 {target.orderNumber} · {target.quantity}개{target.deliveredAt !== null && ` · ${formatMonthDay(target.deliveredAt)} 배송 완료`}
              </p>
            </div>
          </div>

          <p className="mt-6 text-sm font-bold text-ink">상품은 어떠셨어요?</p>
          <div className="mt-2 flex items-center gap-4">
            <StarInput value={rating} onChange={setRating} />
            <span className="text-sm font-bold text-ink">{rating > 0 ? RATING_WORDS[rating] : "별을 눌러 주세요"}</span>
          </div>

          <label htmlFor="review-body" className="mt-6 block text-sm font-bold text-ink">
            리뷰
          </label>
          <textarea
            id="review-body"
            value={body}
            maxLength={REVIEW_BODY_MAX}
            rows={5}
            onChange={(event) => {
              setBody(event.target.value);
            }}
            aria-describedby="review-body-hint"
            className="mt-2 w-full resize-none rounded-md border border-ink p-3 text-base leading-6 text-ink"
          />
          <p id="review-body-hint" className="mt-1 flex justify-between text-xs text-ink-3">
            <span className={length > 0 && length < REVIEW_BODY_MIN ? "font-semibold text-danger" : ""}>{REVIEW_BODY_MIN}자 이상 써 주세요</span>
            <span className="tabular-nums">
              {length.toLocaleString("ko-KR")} / {REVIEW_BODY_MAX.toLocaleString("ko-KR")}
            </span>
          </p>

          <p className="mt-4 text-sm font-bold text-ink">
            사진 <span className="font-medium text-ink-3">최대 {REVIEW_PHOTO_MAX_COUNT}장</span>
          </p>
          <div className="mt-2">
            <PhotoSlots attach={attach} max={REVIEW_PHOTO_MAX_COUNT} addIcon="add" cell="size-18" testId="review-photo-input" />
          </div>

          <p className="mt-4 text-xs-plus leading-5 text-ink-3">구매 확인 리뷰로 표시되고 이름은 가운데 글자를 가려요. 신고가 들어오면 상담원이 확인해요.</p>
          {error !== null && (
            <p role="alert" className="mt-3 rounded-sm bg-danger-soft px-3 py-2 text-xs-plus font-semibold text-danger">
              {error}
            </p>
          )}
        </div>
        <div className="flex shrink-0 gap-2 border-t border-line px-6 py-4">
          <Button variant="secondary" size="lg" className="flex-1" onClick={onClose} disabled={busy}>
            취소
          </Button>
          <Button size="lg" className="flex-2" disabled={!ready} onClick={() => void submit()}>
            {busy ? "올리는 중" : "리뷰 올리기"}
          </Button>
        </div>
      </div>
    </div>
  );
}
