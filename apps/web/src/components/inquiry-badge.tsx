import { INQUIRY_STATUS_LABELS, type InquiryStatus } from "@grabmarket/contracts";

const TONES: Record<InquiryStatus, string> = {
  new: "bg-ink text-on-dark",
  working: "bg-status-preparing-bg text-status-preparing-text",
  answered: "bg-status-delivered-bg text-status-delivered-text",
};

/** 문의 상태 뱃지: 새 문의(잉크), 답변 중(호박색), 답변 완료(초록). 상담원 문의함과 고객 내 문의에 쓴다. */
export function InquiryBadge({ status }: { status: InquiryStatus }) {
  return (
    <span className={`inline-flex h-5 items-center rounded-sm px-2 text-xs font-bold whitespace-nowrap ${TONES[status]}`}>{INQUIRY_STATUS_LABELS[status]}</span>
  );
}
