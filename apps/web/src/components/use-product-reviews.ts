import { type ProductReviewsResponse, REVIEW_PAGE_SIZE, type ReviewSort } from "@grabmarket/contracts";
import { useEffect, useState } from "react";
import { callApi, isApiError } from "../api/client.ts";

export interface ReviewQuery {
  sort: ReviewSort;
  photoOnly: boolean;
  /** 지금까지 보여 줄 리뷰 줄 수. 더 보기를 누를 때마다 한 쪽씩 는다. */
  limit: number;
}

type Loaded = { query: ReviewQuery; revision: number; data: ProductReviewsResponse };

export type ProductReviewsState =
  | { status: "loading" }
  | { status: "error"; message: string }
  /** query는 지금 고른 조건이고, data는 그 조건의 결과가 올 때까지 이전 결과일 수 있다(busy). */
  | { status: "ready"; data: ProductReviewsResponse; query: ReviewQuery; busy: boolean };

const FIRST_PAGE: ReviewQuery = { sort: "latest", photoOnly: false, limit: REVIEW_PAGE_SIZE };

/**
 * 상품의 평점 요약과 리뷰 목록. 정렬·사진만·더 보기를 바꾸면 새 결과가 올 때까지 이전 목록을 흐리게 남긴다.
 * refresh()는 리뷰를 쓰거나 지운 뒤처럼 서버의 값이 바뀌었을 때 다시 읽는다.
 */
export function useProductReviews(productId: number): { state: ProductReviewsState; change: (next: Partial<ReviewQuery>) => void; showMore: () => void; refresh: () => void } {
  const [query, setQuery] = useState<ReviewQuery>(FIRST_PAGE);
  const [revision, setRevision] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failure, setFailure] = useState<{ query: ReviewQuery; revision: number; message: string } | null>(null);

  useEffect(() => {
    let stale = false;
    callApi("listProductReviews", {
      params: { productId },
      query: { sort: query.sort, photoOnly: query.photoOnly ? "true" : "false", limit: query.limit },
    }).then(
      (data) => {
        if (stale) return;
        setLoaded({ query, revision, data });
        setFailure(null);
      },
      (error: unknown) => {
        if (stale) return;
        setFailure({ query, revision, message: isApiError(error) ? error.message : "리뷰를 불러오지 못했어요" });
      },
    );
    return () => {
      stale = true;
    };
  }, [productId, query, revision]);

  let state: ProductReviewsState;
  if (failure !== null && failure.query === query && failure.revision === revision) state = { status: "error", message: failure.message };
  else if (loaded === null) state = { status: "loading" };
  else state = { status: "ready", data: loaded.data, query, busy: loaded.query !== query || loaded.revision !== revision };

  return {
    state,
    change: (next) => {
      setQuery((current) => ({ ...current, ...next, limit: REVIEW_PAGE_SIZE }));
    },
    showMore: () => {
      setQuery((current) => ({ ...current, limit: current.limit + REVIEW_PAGE_SIZE }));
    },
    refresh: () => {
      setRevision((current) => current + 1);
    },
  };
}
