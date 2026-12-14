import { REVIEW_PHOTO_MAX_BYTES, REVIEW_PHOTO_TYPES } from "@grabmarket/contracts";
import express from "express";
import { z } from "zod";
import { type PhotoType, sniffImageType } from "../domain/image.ts";

/** 사진 본문은 JSON이 아니라 이미지 파일 그대로다. 크기 상한은 리뷰 사진과 같다. */
export const photoBodyParser = express.raw({ type: [...REVIEW_PHOTO_TYPES], limit: REVIEW_PHOTO_MAX_BYTES });

/** 헤더에 적힌 종류가 아니라 파일 맨 앞 바이트로 확인한다. */
const PhotoBodySchema = z
  .instanceof(Buffer, { message: "이미지 파일(JPEG, PNG, WebP)을 보내 주세요" })
  .refine((data) => data.length > 0, { message: "빈 파일입니다" })
  .refine((data) => sniffImageType(data) !== undefined, { message: "JPEG, PNG, WebP 사진만 올릴 수 있어요" });

export function parsePhotoBody(body: unknown): { contentType: PhotoType; data: Buffer } {
  const data = PhotoBodySchema.parse(body);
  const contentType = sniffImageType(data);
  if (contentType === undefined) throw new Error("검사를 통과한 사진의 종류를 읽지 못했습니다");
  return { contentType, data };
}
