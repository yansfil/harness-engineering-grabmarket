import type { InquiryPhoto } from "@grabmarket/contracts";

/** 문의에 붙은 사진. 누르면 원본을 새 탭에서 연다. 한 칸의 크기는 쓰는 화면이 정한다. */
export function InquiryPhotos({ photos, cell, className = "" }: { photos: InquiryPhoto[]; cell: string; className?: string }) {
  if (photos.length === 0) return null;
  return (
    <ul aria-label="첨부 사진" className={`flex flex-wrap gap-2 ${className}`}>
      {photos.map((photo, index) => (
        <li key={photo.id}>
          <a
            href={photo.url}
            target="_blank"
            rel="noreferrer"
            aria-label={`첨부 사진 ${String(index + 1)} 크게 보기`}
            className="block rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            <img src={photo.url} alt={`첨부 사진 ${String(index + 1)}`} className={`${cell} rounded-md border border-line bg-canvas object-cover`} />
          </a>
        </li>
      ))}
    </ul>
  );
}
