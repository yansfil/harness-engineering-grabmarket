/** 이름 가운데 글자를 가린다. 김서연 → 김*연, 이도 → 이*, 남궁민수 → 남**수 */
export function maskName(name: string): string {
  const chars = Array.from(new Intl.Segmenter("ko", { granularity: "grapheme" }).segment(name), (part) => part.segment);
  if (chars.length <= 1) return name;
  if (chars.length === 2) return `${chars[0]}*`;
  return `${chars[0]}${"*".repeat(chars.length - 2)}${chars[chars.length - 1]}`;
}
