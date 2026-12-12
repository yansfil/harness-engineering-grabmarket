import type { ReviewTarget } from "@grabmarket/contracts";
import { Button } from "./button.tsx";

/** 주문 상세의 상품 줄 끝에 붙는 리뷰 버튼. 쓸 수 있으면 쓰기, 썼으면 흐린 "리뷰 씀", 기간이 지났으면 안내만. 배송 전이면 아무것도 없다. */
export function ReviewLineAction({ target, onWrite }: { target: ReviewTarget | undefined; onWrite: (target: ReviewTarget) => void }) {
  if (target === undefined || target.state === "pending") return null;
  if (target.state === "writable") {
    return (
      <Button
        size="sm"
        className="h-10 shrink-0 max-md:ml-20"
        onClick={() => {
          onWrite(target);
        }}
      >
        리뷰 쓰기
      </Button>
    );
  }
  if (target.state === "written") {
    return (
      <Button variant="secondary" size="sm" className="h-10 shrink-0 max-md:ml-20" disabled>
        리뷰 씀
      </Button>
    );
  }
  return <span className="shrink-0 text-xs-plus text-ink-3 max-md:ml-20">리뷰 기간이 지났어요</span>;
}
