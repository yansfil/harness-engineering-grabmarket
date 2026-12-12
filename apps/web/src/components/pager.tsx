import { Link } from "react-router";
import { Icon } from "./icon.tsx";

/** 쪽 번호. 지금 쪽 앞뒤로 최대 다섯 쪽을 보인다. hrefFor는 그 쪽의 주소(지금 거르기 조건을 그대로 둔다). */
export function Pager({ page, pageSize, total, hrefFor }: { page: number; pageSize: number; total: number; hrefFor: (page: number) => string }) {
  const last = Math.max(1, Math.ceil(total / pageSize));
  const first = Math.max(1, Math.min(page - 2, last - 4));
  const pages = Array.from({ length: Math.min(5, last) }, (_, index) => first + index);
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const step = "inline-flex size-8 items-center justify-center rounded-sm text-sm font-bold";
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-ink-2 tabular-nums">
        전체 {total.toLocaleString("ko-KR")}건 중 {from.toLocaleString("ko-KR")}~{to.toLocaleString("ko-KR")}
      </p>
      {last > 1 && (
        <nav aria-label="쪽 번호" className="flex items-center gap-1">
          {page > 1 && (
            <Link to={hrefFor(page - 1)} aria-label="이전 쪽" className={`${step} text-ink-2`}>
              <Icon name="chevronLeft" className="size-5" />
            </Link>
          )}
          {pages.map((number) => (
            <Link
              key={number}
              to={hrefFor(number)}
              aria-current={number === page ? "page" : undefined}
              className={`${step} tabular-nums ${number === page ? "bg-ink text-on-dark" : "text-ink"}`}
            >
              {number}
            </Link>
          ))}
          {page < last && (
            <Link to={hrefFor(page + 1)} aria-label="다음 쪽" className={`${step} text-ink-2`}>
              <Icon name="chevronRight" className="size-5" />
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
