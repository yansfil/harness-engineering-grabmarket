import { REPORT_REASON_LABELS, type ReportReason, ReportReasonSchema, type Review } from "@grabmarket/contracts";
import { useState } from "react";
import { callApi, isApiError } from "../api/client.ts";
import { ConfirmDialog, fieldClass, labelClass } from "../legacy/ui.tsx";

const REASONS = ReportReasonSchema.options;

function messageOf(error: unknown): string {
  return isApiError(error) ? error.message : "처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.";
}

/** 리뷰 신고. 사유를 고르면 상담원이 확인한다. */
export function ReportDialog({ review, onClose, onDone }: { review: Review; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState<ReportReason>("spam");
  const [detail, setDetail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await callApi("reportReview", { params: { reviewId: review.id }, body: { reason, detail: detail.trim() === "" ? undefined : detail } });
      onDone();
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  }

  return (
    <ConfirmDialog
      title="리뷰를 신고할까요?"
      body="신고가 들어오면 상담원이 확인한 뒤 가려요. 신고한 사람은 알려지지 않아요."
      confirmLabel="신고하기"
      busy={busy}
      error={error}
      onClose={onClose}
      onConfirm={() => void confirm()}
    >
      <fieldset className="mt-4 flex flex-col gap-2">
        <legend className={labelClass}>신고 사유</legend>
        {REASONS.map((value) => (
          <label key={value} className="flex items-center gap-2 text-sm text-ink">
            <input
              type="radio"
              name="report-reason"
              value={value}
              checked={reason === value}
              onChange={() => {
                setReason(value);
              }}
              className="size-4 accent-ink"
            />
            {REPORT_REASON_LABELS[value]}
          </label>
        ))}
      </fieldset>
      <label className="mt-3 flex flex-col gap-1">
        <span className={labelClass}>
          자세한 내용 <span className="font-medium text-ink-3">(선택, 200자까지)</span>
        </span>
        <textarea
          value={detail}
          maxLength={200}
          rows={3}
          onChange={(event) => {
            setDetail(event.target.value);
          }}
          className={`${fieldClass} h-auto py-2`}
        />
      </label>
    </ConfirmDialog>
  );
}

/** 내 리뷰 삭제. 지우면 되돌릴 수 없고 상품 평점에서도 빠진다. */
export function DeleteReviewDialog({ review, onClose, onDone }: { review: Review; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await callApi("deleteReview", { params: { reviewId: review.id } });
      onDone();
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  }

  return (
    <ConfirmDialog
      title="리뷰를 지울까요?"
      body={
        <ul className="flex flex-col gap-1">
          <li>{review.productName} 리뷰와 사진이 모두 지워져요.</li>
          <li>상품 평점에서도 빠져요.</li>
          <li>지우면 되돌릴 수 없어요.</li>
        </ul>
      }
      confirmLabel="리뷰 삭제"
      busy={busy}
      error={error}
      onClose={onClose}
      onConfirm={() => void confirm()}
    />
  );
}
