// 내 배송 모아 보기
import { type ReactNode, useState } from "react";
import { Link, useLoaderData } from "react-router";
import { Button, LinkButton } from "../components/button.tsx";
import { Loaded } from "../components/loaded.tsx";
import { Page } from "../components/page.tsx";
import { EmptyState } from "../components/states.tsx";
import { StatusBadge } from "../components/status-badge.tsx";
import { streamed } from "../lib/streamed.ts";
import { legacyGet } from "./legacyApi.ts";
import { PageTitle, Panel, TableSkeleton } from "./ui.tsx";

export function shipmentsLoader() {
  return { result: streamed(legacyGet("/api/shipments/mine")) };
}

export function ShipmentsPage() {
  const { result } = useLoaderData<typeof shipmentsLoader>();
  return (
    <Page>
      <PageTitle title="배송 조회" />
      <Loaded resolve={result} failure="배송 정보를 불러오지 못했어요" skeleton={<TableSkeleton rows={4} />}>
        {(data: any) =>
          data.moving.length + data.arrived.length + data.waiting.length === 0 ? (
            <div className="rounded-md border border-line bg-ground">
              <EmptyState title="배송 중인 상품이 없어요" hint="주문하면 여기서 배송 단계를 볼 수 있어요">
                <LinkButton to="/" size="lg">
                  쇼핑하러 가기
                </LinkButton>
              </EmptyState>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <Panel title={"배송 중 " + data.moving.length + "건"}>
                {data.moving.length === 0 ? <p className="px-4 py-5 text-sm text-ink-3 md:px-6">지금 배송 중인 상품이 없어요.</p> : <MovingList rows={data.moving} />}
              </Panel>
              {data.waiting.length > 0 && (
                <Panel title={"출고 준비 " + data.waiting.length + "건"}>
                  <ul>
                    {data.waiting.map((w: any) => (
                      <ShipmentRow key={w.orderId} to={"/orders/" + w.orderId} row={w} aside={<span className="text-xs-plus text-ink-3">{w.shipByText}</span>} badge={<StatusBadge status={w.status} />} />
                    ))}
                  </ul>
                </Panel>
              )}
              {data.arrived.length > 0 && (
                <ArrivedPanel rows={data.arrived} />
              )}
            </div>
          )
        }
      </Loaded>
    </Page>
  );
}

/** 배송 조회 한 줄: 대표 상품 썸네일과 이름 · 외 n건 · 수량. 오른쪽 끝 글과 배지, 아래 덧붙이는 내용은 줄 종류마다 다르다 */
function ShipmentRow({ to, row, aside, badge, children }: { to: string; row: any; aside: ReactNode; badge?: ReactNode; children?: ReactNode }) {
  return (
    <li className="border-b border-line last:border-b-0">
      <Link to={to} className="flex items-start gap-4 px-4 py-4 md:px-6">
        <img src={row.imageUrl} alt="" loading="lazy" className="size-16 shrink-0 rounded-sm bg-canvas object-cover" />
        <span className="flex min-w-0 flex-1 flex-col gap-2">
          <span className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
            <span className="min-w-0">
              <span className="flex items-baseline gap-1 text-sm font-bold text-ink">
                <span className="truncate">{row.productName}</span>
                {row.moreCount > 0 && <span className="shrink-0 text-ink-2">외 {row.moreCount}건</span>}
              </span>
              <span className="mt-0.5 flex items-center gap-2 text-xs-plus text-ink-3">
                {row.shortOrderNumber} · 수량 {row.quantity}개{badge}
              </span>
            </span>
            {aside}
          </span>
          {children}
        </span>
      </Link>
    </li>
  );
}

function MovingList({ rows }: { rows: any[] }) {
  return (
    <ul>
      {rows.map((s: any) => (
        <ShipmentRow key={s.orderId} to={"/orders/" + s.orderId + "/tracking"} row={s} aside={<span className="text-sm font-bold text-ink">{s.arrivalText}</span>}>
          <span className="grid gap-1" style={{ gridTemplateColumns: "repeat(" + s.stepCount + ", minmax(0, 1fr))" }} aria-label={s.stepText}>
            {Array.from({ length: s.stepCount }).map((_, i) => (
              <span key={i} aria-hidden="true" className={`h-1.5 rounded-sm ${i < s.stepIndex ? "bg-ink" : i === s.stepIndex ? "border border-ink bg-accent" : "bg-line"}`} />
            ))}
          </span>
          <span className="text-xs-plus text-ink-2">
            {s.stepText} · {s.courierName} {s.trackingNo}
          </span>
        </ShipmentRow>
      ))}
    </ul>
  );
}

function ArrivedPanel({ rows }: { rows: any[] }) {
  const [shown, setShown] = useState(10);
  return (
    <Panel title="도착한 상품">
      <ul>
        {rows.slice(0, shown).map((s: any) => (
          <ShipmentRow key={s.orderId} to={"/orders/" + s.orderId + "/tracking"} row={s} badge={<StatusBadge status="delivered" />} aside={<span className="text-xs-plus text-ink-3">{s.arrivalText}</span>} />
        ))}
      </ul>
      {rows.length > shown && (
        <div className="border-t border-line px-4 py-3 text-center md:px-6">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setShown(shown + 10);
            }}
          >
            더 보기 ({shown}/{rows.length})
          </Button>
        </div>
      )}
    </Panel>
  );
}
