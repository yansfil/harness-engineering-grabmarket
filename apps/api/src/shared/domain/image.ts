import type { REVIEW_PHOTO_TYPES } from "@grabmarket/contracts";

/** 올릴 수 있는 사진 종류. 리뷰 사진과 문의 사진이 함께 쓴다. */
export type PhotoType = (typeof REVIEW_PHOTO_TYPES)[number];

/** 파일 맨 앞 바이트로 이미지 종류를 읽는다. 헤더에 적힌 종류가 아니라 실제 내용을 믿는다. */
export function sniffImageType(data: Uint8Array): PhotoType | undefined {
  const startsWith = (bytes: number[], offset = 0): boolean => bytes.every((byte, index) => data[offset + index] === byte);
  if (startsWith([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  return undefined;
}
