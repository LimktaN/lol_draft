// 자체 제작 포지션 아이콘: 협곡 지도 위의 라인 위치를 나타낸다.
const MAP = '<rect x="3" y="3" width="18" height="18" rx="3" stroke-width="1.5" opacity=".35"/>';
const SHAPES = {
  TOP: `${MAP}<path d="M7 17V7h10"/>`,
  MID: `${MAP}<path d="M7 17 17 7"/>`,
  BOTTOM: `${MAP}<path d="M7 17h10V7"/>`,
  JUNGLE: '<path d="M12 21V10M12 14C7 14 4.500 11 4.500 5.500 9.500 5.500 12 8.500 12 14ZM12 17.500c4.500 0 7-2.500 7-7-4.500 0-7 2.500-7 7Z" stroke-width="2"/>',
  SUPPORT: '<path d="m12 3 7.500 2.800V11c0 5-3.200 8.200-7.500 10-4.300-1.800-7.500-5-7.500-10V5.800Z" stroke-width="2"/><path d="M12 8v7M8.500 11.500h7" stroke-width="2"/>',
};
export const positionIcon = (pos) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SHAPES[pos]}</svg>`;
