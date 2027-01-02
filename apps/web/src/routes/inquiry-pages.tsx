import {
  INQUIRY_BODY_MAX,
  INQUIRY_CATEGORY_LABELS,
  INQUIRY_PHOTO_MAX_COUNT,
  INQUIRY_TITLE_MAX,
  type InquiryCategory,
  InquiryCategorySchema,
  type MyInquiry,
  type OrderSummary,
} from "@grabmarket/contracts";
import { type ReactNode, type SubmitEvent, useState } from "react";
import { NavLink, useLoaderData, useNavigate, useSearchParams } from "react-router";
import { type ApiError, callApi, isApiError } from "../api/client.ts";
import { Button, LinkButton } from "../components/button.tsx";
import { Icon } from "../components/icon.tsx";
import { InquiryBadge } from "../components/inquiry-badge.tsx";
import { InquiryPhotos } from "../components/inquiry-photos.tsx";
import { Loaded } from "../components/loaded.tsx";
import { Page } from "../components/page.tsx";
import { PhotoSlots, usePhotoAttach } from "../components/photo-attach.tsx";
import { Bone, EmptyState } from "../components/states.tsx";
import { formatMonthDay, formatShortTime, krw } from "../lib/format.ts";
import { streamed } from "../lib/streamed.ts";
import { summarize } from "./orders-pages.tsx";

const CATEGORIES = InquiryCategorySchema.options;

export function myInquiriesLoader() {
  return { result: streamed(callApi("listMyInquiries")) };
}

export function newInquiryLoader() {
  return { inquiries: streamed(callApi("listMyInquiries")), orders: streamed(callApi("listMyOrders", { query: {} })) };
}

const tabClass = ({ isActive }: { isActive: boolean }) =>
  `relative flex h-10 items-center text-base ${isActive ? "font-extrabold text-ink" : "font-semibold text-ink-2"}`;

/** 1:1 문의 제목과 두 탭(문의하기 · 내 문의) */
function InquiryTabs({ count }: { count: number | null }) {
  const tabs = [
    { to: "/inquiries/new", label: "문의하기" },
    { to: "/inquiries", label: count === null ? "내 문의" : `내 문의 ${String(count)}` },
  ];
  return (
    <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
      <h1 className="text-xl leading-10 font-extrabold text-ink">1:1 문의</h1>
      <nav aria-label="1:1 문의 메뉴" className="flex gap-5">
        {tabs.map((tab) => (
          <NavLink key={tab.to} to={tab.to} end className={tabClass}>
            {({ isActive }) => (
              <>
                {tab.label}
                {isActive && <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.75 bg-accent" />}
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

// ---- 내 문의 ----

export function MyInquiriesPage() {
  const { result } = useLoaderData<typeof myInquiriesLoader>();
  return (
    <Page>
      <Loaded
        resolve={result}
        failure="내 문의를 불러오지 못했어요"
        skeleton={
          <>
            <InquiryTabs count={null} />
            <div aria-hidden="true" className="mt-4 flex flex-col gap-2">
              <Bone className="h-14 w-full" />
              <Bone className="h-14 w-full" />
            </div>
          </>
        }
      >
        {({ inquiries }) => (
          <>
            <InquiryTabs count={inquiries.length} />
            <MyInquiryList inquiries={inquiries} />
          </>
        )}
      </Loaded>
    </Page>
  );
}

function MyInquiryList({ inquiries }: { inquiries: MyInquiry[] }) {
  const [params] = useSearchParams();
  const [open, setOpen] = useState<number | null>(() => Number(params.get("open")) || null);
  const justAsked = params.get("open") !== null;
  if (inquiries.length === 0) {
    return (
      <div className="mt-4 rounded-md border border-line bg-ground">
        <EmptyState title="아직 남긴 문의가 없어요" hint="주문 · 배송 · 반품 · 상품에 대해 궁금한 점을 남겨 주세요">
          <LinkButton to="/inquiries/new">문의하기</LinkButton>
        </EmptyState>
      </div>
    );
  }
  return (
    <>
      {justAsked && (
        <p role="status" className="mt-4 rounded-sm bg-status-delivered-bg px-3 py-2 text-xs-plus font-semibold text-status-delivered-text">
          문의를 남겼어요. 답변이 달리면 알림톡으로 알려 드려요
        </p>
      )}
      <ul className="mt-4 overflow-hidden rounded-md border border-line bg-ground">
        {inquiries.map((inquiry) => (
          <MyInquiryRow
            key={inquiry.id}
            inquiry={inquiry}
            open={open === inquiry.id}
            onToggle={() => {
              setOpen((current) => (current === inquiry.id ? null : inquiry.id));
            }}
          />
        ))}
      </ul>
    </>
  );
}

function MyInquiryRow({ inquiry, open, onToggle }: { inquiry: MyInquiry; open: boolean; onToggle: () => void }) {
  const panelId = `inquiry-${String(inquiry.id)}`;
  return (
    <li className={`border-t border-line first:border-t-0 ${open ? "bg-accent-soft" : ""}`}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={onToggle}
        className="grid w-full grid-cols-[auto_1fr_auto] items-center gap-x-4 gap-y-1 px-4 py-4 text-left md:grid-cols-[6.5rem_6rem_1fr_auto_1.5rem] md:px-6"
      >
        <span>
          <InquiryBadge status={inquiry.status} />
        </span>
        <span className="text-xs-plus text-ink-2 max-md:col-start-2">{INQUIRY_CATEGORY_LABELS[inquiry.category]}</span>
        <span className="col-span-3 text-sm font-bold text-ink md:col-span-1 md:text-base">{inquiry.title}</span>
        <time dateTime={inquiry.createdAt} className="text-xs-plus text-ink-3 tabular-nums max-md:col-start-3 max-md:row-start-1 md:text-sm">
          {formatShortTime(inquiry.createdAt)}
        </time>
        <Icon name="chevronRight" className={`size-5 text-ink-2 transition-transform max-md:hidden ${open ? "-rotate-90" : "rotate-90"}`} />
      </button>
      {open && (
        <div id={panelId} className="px-4 pb-5 md:pr-6 md:pl-34">
          <p className="text-sm leading-6 whitespace-pre-line text-ink-2">
            {inquiry.order !== null && <span className="font-semibold text-ink">주문 {inquiry.order.orderNumber} · </span>}
            {inquiry.body}
          </p>
          <InquiryPhotos photos={inquiry.photos} cell="size-24" className="mt-3" />
          {inquiry.answer === null ? (
            <p className="mt-3 text-xs-plus text-ink-3">{inquiry.status === "working" ? "상담원이 답변을 쓰고 있어요" : "상담원이 확인하면 답변을 드려요"}</p>
          ) : (
            <div className="mt-3 rounded-md border border-line bg-ground p-4">
              <p className="flex flex-wrap items-center gap-2 text-sm">
                <span className="rounded-sm bg-accent px-1.5 py-0.5 text-xs font-bold text-ink">상담원</span>
                <b className="font-bold text-ink">{inquiry.answer.agentName}</b>
                <time dateTime={inquiry.answer.answeredAt} className="text-ink-3 tabular-nums">
                  {formatShortTime(inquiry.answer.answeredAt)}
                </time>
              </p>
              <p className="mt-2 text-base leading-6.5 whitespace-pre-line text-ink">{inquiry.answer.body}</p>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

// ---- 문의하기 ----

export function NewInquiryPage() {
  const { inquiries, orders } = useLoaderData<typeof newInquiryLoader>();
  return (
    <Page>
      <Loaded
        resolve={Promise.all([inquiries, orders])}
        failure="문의 화면을 불러오지 못했어요"
        skeleton={
          <>
            <InquiryTabs count={null} />
            <Bone className="mt-4 h-96 w-full max-w-190" />
          </>
        }
      >
        {([mine, { orders: list }]) => (
          <>
            <InquiryTabs count={mine.inquiries.length} />
            <InquiryForm orders={list} />
          </>
        )}
      </Loaded>
    </Page>
  );
}

const fieldClass = "w-full rounded-md border border-ink-3 bg-ground px-4 text-base text-ink placeholder:text-ink-3 aria-invalid:border-danger";

function orderLabel(order: OrderSummary): string {
  return `${order.orderNumber} · ${formatMonthDay(order.createdAt)} · ${summarize(order)} · ${krw(order.total)}`;
}

function InquiryForm({ orders }: { orders: OrderSummary[] }) {
  const navigate = useNavigate();
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [category, setCategory] = useState<InquiryCategory | null>(null);
  const [orderId, setOrderId] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [state, setState] = useState<{ status: "idle" | "sending" } | { status: "failed"; error: ApiError }>({ status: "idle" });
  const [missingCategory, setMissingCategory] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const attach = usePhotoAttach(
    async (photo) => (await callApi("uploadInquiryPhoto", { body: photo })).photo.id,
    setPhotoError,
    async (photoId) => {
      await callApi("discardInquiryPhoto", { params: { photoId } });
    },
  );
  const errors = state.status === "failed" ? (state.error.fieldErrors ?? {}) : {};

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (attach.uploading) return;
    if (category === null) {
      setMissingCategory(true);
      return;
    }
    setState({ status: "sending" });
    try {
      const { inquiry } = await callApi("createInquiry", { body: { idempotencyKey, category, orderId, title, body, photoIds: attach.ids } });
      void navigate(`/inquiries?open=${String(inquiry.id)}`);
    } catch (error) {
      if (!isApiError(error)) throw error;
      setState({ status: "failed", error });
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="mt-4 max-w-190 rounded-md border border-line bg-ground p-4 md:p-6">
      <fieldset aria-describedby={missingCategory ? "inquiry-category-error" : undefined}>
        <legend className="text-sm font-bold text-ink">무엇을 문의하시나요?</legend>
        <div className="mt-2.5 flex flex-wrap gap-2">
          {CATEGORIES.map((value) => (
            <label
              key={value}
              className="inline-flex h-10 cursor-pointer items-center rounded-md border border-line bg-ground px-4 text-sm font-semibold text-ink-2 has-checked:border-ink has-checked:bg-accent-soft has-checked:font-extrabold has-checked:text-ink has-focus-visible:outline-2 has-focus-visible:outline-ink"
            >
              <input
                type="radio"
                name="category"
                value={value}
                checked={category === value}
                onChange={() => {
                  setCategory(value);
                  setMissingCategory(false);
                }}
                className="sr-only"
              />
              {INQUIRY_CATEGORY_LABELS[value]}
            </label>
          ))}
        </div>
        {missingCategory && (
          <p id="inquiry-category-error" className="mt-1.5 text-xs-plus font-semibold text-danger">
            문의 분류를 골라 주세요
          </p>
        )}
      </fieldset>

      <Field label="관련 주문" optional htmlFor="inquiry-order" error={errors.orderId?.[0]}>
        <select
          id="inquiry-order"
          value={orderId ?? ""}
          onChange={(event) => {
            setOrderId(event.target.value === "" ? null : Number(event.target.value));
          }}
          className={`${fieldClass} h-12`}
        >
          <option value="">주문과 관계없는 문의예요</option>
          {orders.map((order) => (
            <option key={order.id} value={order.id}>
              {orderLabel(order)}
            </option>
          ))}
        </select>
      </Field>

      <Field label="제목" htmlFor="inquiry-title" error={errors.title?.[0]}>
        <input
          id="inquiry-title"
          value={title}
          maxLength={INQUIRY_TITLE_MAX}
          onChange={(event) => {
            setTitle(event.target.value);
          }}
          placeholder="예: 감귤 한 상자가 눌려서 왔어요"
          aria-invalid={errors.title !== undefined}
          className={`${fieldClass} h-12`}
        />
      </Field>

      <Field label="내용" htmlFor="inquiry-body" error={errors.body?.[0]}>
        <textarea
          id="inquiry-body"
          value={body}
          maxLength={INQUIRY_BODY_MAX}
          rows={6}
          onChange={(event) => {
            setBody(event.target.value);
          }}
          placeholder="상황을 자세히 적어 주시면 더 빨리 도와드릴 수 있어요"
          aria-invalid={errors.body !== undefined}
          className={`${fieldClass} py-3 leading-6.5`}
        />
        <div className="mt-3">
          <PhotoSlots attach={attach} max={INQUIRY_PHOTO_MAX_COUNT} addIcon="addAPhoto" cell="size-16" testId="inquiry-photo-input" />
          {photoError !== null && (
            <p role="alert" className="mt-1.5 text-xs-plus font-semibold text-danger">
              {photoError}
            </p>
          )}
        </div>
      </Field>

      <p className="mt-5 rounded-sm bg-canvas px-4 py-3 text-xs-plus text-ink-2">답변이 달리면 가입하신 번호로 알림톡을 보내 드려요. 답변은 내 문의에서 볼 수 있어요.</p>
      {state.status === "failed" && state.error.fieldErrors === undefined && (
        <p role="alert" className="mt-3 rounded-sm bg-danger-soft px-3 py-2 text-xs-plus font-semibold text-danger">
          {state.error.message}
        </p>
      )}
      <div className="mt-5 flex justify-end">
        <Button type="submit" size="lg" disabled={state.status === "sending" || attach.uploading} className="max-md:w-full">
          {state.status === "sending" ? "남기는 중" : "문의 남기기"}
        </Button>
      </div>
    </form>
  );
}

function Field({ label, optional = false, htmlFor, error, children }: { label: string; optional?: boolean; htmlFor: string; error: string | undefined; children: ReactNode }) {
  return (
    <div className="mt-5">
      <label htmlFor={htmlFor} className="mb-2 block text-sm font-bold text-ink">
        {label}
        {optional && <span className="ml-1 text-xs-plus font-normal text-ink-3">선택</span>}
      </label>
      {children}
      {error !== undefined && <p className="mt-1.5 text-xs-plus font-semibold text-danger">{error}</p>}
    </div>
  );
}
