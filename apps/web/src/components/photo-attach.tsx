import { REVIEW_PHOTO_MAX_BYTES, REVIEW_PHOTO_TYPES } from "@grabmarket/contracts";
import { useEffect, useRef, useState } from "react";
import { isApiError } from "../api/client.ts";
import { Icon, type IconName } from "./icon.tsx";

export interface AttachedPhoto {
  /** 서버에 올라간 사진 번호. 올리는 중이면 null */
  id: number | null;
  /** 고른 파일을 화면에 보이는 임시 주소 */
  preview: string;
}

const MAX_SIDE = 1600;

/** 3MB가 넘는 사진은 긴 변 1600px의 JPEG로 줄인다. 줄여도 크거나 읽을 수 없으면 undefined. */
async function shrink(file: File): Promise<Blob | undefined> {
  if (file.size <= REVIEW_PHOTO_MAX_BYTES) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/jpeg", 0.85);
    });
    return blob !== null && blob.size <= REVIEW_PHOTO_MAX_BYTES ? blob : undefined;
  } catch {
    return undefined;
  }
}

export interface PhotoAttach {
  photos: AttachedPhoto[];
  /** 사진을 고른 뒤 줄이고 올리는 일이 끝나기 전까지 true */
  uploading: boolean;
  /** 올리기를 마친 사진 번호 */
  ids: number[];
  add: (file: File) => Promise<void>;
  remove: (preview: string) => void;
}

/**
 * 고른 사진을 줄여 올리고 번호를 모은다. 리뷰 쓰기 창과 1:1 문의 쓰기가 함께 쓴다.
 * upload는 서버에 한 장 올리는 호출이고, 알릴 실패 문구는 onError(null이면 지움)로 넘긴다.
 * discard가 있으면 사진을 뺄 때 서버에 올라간 사진도 지운다(올려 둔 사진이 쌓이지 않게).
 */
export function usePhotoAttach(
  upload: (photo: Blob) => Promise<number>,
  onError: (message: string | null) => void,
  discard?: (id: number) => Promise<void>,
): PhotoAttach {
  const [photos, setPhotos] = useState<AttachedPhoto[]>([]);
  const [busy, setBusy] = useState(0);
  const previews = useRef<string[]>([]);

  useEffect(() => {
    const urls = previews.current;
    return () => {
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, []);

  async function add(file: File) {
    onError(null);
    if (!(REVIEW_PHOTO_TYPES as readonly string[]).includes(file.type)) {
      onError("JPEG, PNG, WebP 사진만 올릴 수 있어요.");
      return;
    }
    // 고른 순간부터 줄이고 올리는 일이 끝날 때까지 제출을 막는다.
    setBusy((count) => count + 1);
    try {
      const blob = await shrink(file);
      if (blob === undefined) {
        onError("사진이 너무 커요. 3MB 이하 사진을 골라 주세요.");
        return;
      }
      const preview = URL.createObjectURL(blob);
      previews.current.push(preview);
      setPhotos((current) => [...current, { id: null, preview }]);
      try {
        const id = await upload(blob);
        setPhotos((current) => current.map((item) => (item.preview === preview ? { ...item, id } : item)));
      } catch (failure) {
        setPhotos((current) => current.filter((item) => item.preview !== preview));
        onError(isApiError(failure) ? failure.message : "사진을 올리지 못했어요. 다시 시도해 주세요.");
      }
    } finally {
      setBusy((count) => count - 1);
    }
  }

  return {
    photos,
    uploading: busy > 0,
    ids: photos.flatMap((photo) => (photo.id === null ? [] : [photo.id])),
    add,
    remove: (preview) => {
      const removed = photos.find((item) => item.preview === preview);
      setPhotos((current) => current.filter((item) => item.preview !== preview));
      if (removed?.id != null && discard !== undefined) {
        // 지우지 못해도 쓰는 데는 지장이 없다. 한 시간 뒤 서버가 쓰다 만 사진으로 지운다.
        discard(removed.id).catch((failure: unknown) => {
          console.warn("올려 둔 사진을 지우지 못했습니다", failure);
        });
      }
    },
  };
}

/** 올린 사진 칸들과 마지막의 사진 추가 칸. 한 칸의 크기와 추가 아이콘은 쓰는 화면이 정한다. */
export function PhotoSlots({
  attach,
  max,
  addIcon,
  cell,
  testId,
}: {
  attach: PhotoAttach;
  max: number;
  addIcon: IconName;
  /** 한 칸의 크기 클래스 (예: size-18) */
  cell: string;
  testId: string;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  return (
    <ul className="flex flex-wrap gap-2">
      {attach.photos.map((photo) => (
        <li key={photo.preview} className="relative">
          <img src={photo.preview} alt="올린 사진" className={`${cell} rounded-md border border-line object-cover ${photo.id === null ? "opacity-50" : ""}`} />
          <button
            type="button"
            aria-label="사진 빼기"
            onClick={() => {
              attach.remove(photo.preview);
            }}
            className="absolute -top-2 -right-2 flex size-6 items-center justify-center rounded-pill bg-ink text-on-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            <Icon name="close" className="size-4" />
          </button>
        </li>
      ))}
      {attach.photos.length < max && (
        <li>
          <button
            type="button"
            aria-label="사진 추가"
            disabled={attach.uploading}
            onClick={() => fileInput.current?.click()}
            className={`${cell} flex items-center justify-center rounded-md border border-dashed border-ink-3 text-ink-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-50`}
          >
            <Icon name={addIcon} className="size-6" />
          </button>
          <input
            ref={fileInput}
            type="file"
            accept={REVIEW_PHOTO_TYPES.join(",")}
            className="sr-only"
            tabIndex={-1}
            data-testid={testId}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file !== undefined) void attach.add(file);
            }}
          />
        </li>
      )}
    </ul>
  );
}
