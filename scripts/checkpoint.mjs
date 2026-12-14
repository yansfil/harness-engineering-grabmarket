// 강사용 체크포인트 올리기: npm run checkpoint -- part2
// Node 확인 → GitHub 확인 → 태그와 이슈 목록 올리기(tools/setup/src/make-checkpoint.ts).
// 이 파일은 지원하지 않는 Node에서도 돌아 "Node 확인" 실패를 보여야 하므로, Node를 확인한 뒤에만 TypeScript 모듈을 불러온다.
import { checkNode } from "../tools/setup/node-check.mjs";

if (!checkNode("checkpoint.mjs", 3)) process.exit(1);

import("../tools/setup/src/make-checkpoint.ts")
  .then((checkpoint) => checkpoint.runCheckpoint(process.argv.slice(2)))
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error("checkpoint.mjs: 예상하지 못한 오류로 멈췄습니다.", error);
    process.exit(1);
  });
