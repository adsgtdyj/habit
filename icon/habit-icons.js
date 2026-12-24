/**
 * habit 16 个习惯图标（单色线性 SVG，24×24 viewBox，stroke=currentColor 语义
 * —— 由 wxss 里的 background-image data URI 定色，跟随习惯色或固定色）。
 *
 * 生成方式：node habit-icons.js  →  产出 icon/habit-svg/<key>.svg（供预览）
 * 小程序端用 utils/store.js 的 habitIconSvg(key) 生成 inline data URI。
 */

const PATHS = {
  // 哑铃
  fitness: [
    '<path d="M6.5 8.5v7M17.5 8.5v7"/>',
    '<path d="M3.5 10v4M20.5 10v4"/>',
    '<path d="M6.5 12h11"/>'
  ],
  // 翻开的书
  book: [
    '<path d="M12 7c-2-1.5-4.5-2-8-2v12c3.5 0 6 .5 8 2 2-1.5 4.5-2 8-2V5c-3.5 0-6 .5-8 2z"/>',
    '<path d="M12 7v14"/>'
  ],
  // 水滴
  water: [
    '<path d="M12 3c3 4 6 7 6 10.5A6 6 0 0 1 6 13.5C6 10 9 7 12 3z"/>'
  ],
  // 拉伸（人形舒展）
  stretch: [
    '<circle cx="12" cy="5" r="2.2"/>',
    '<path d="M12 8v7"/>',
    '<path d="M8 10.5l4 1.5 4-1.5"/>',
    '<path d="M12 15l-3 6M12 15l3 6"/>'
  ],
  // 月亮
  moon: [
    '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/>'
  ],
  // 音符
  music: [
    '<path d="M9 18V6l10-2v12"/>',
    '<circle cx="6.5" cy="18" r="2.5"/>',
    '<circle cx="16.5" cy="16" r="2.5"/>'
  ],
  // 笔
  pen: [
    '<path d="M4 20l4-1 11-11-3-3L5 16z"/>',
    '<path d="M14 6l3 3"/>'
  ],
  // 苹果
  apple: [
    '<path d="M12 7c-1.5-1-3-1.5-4.5-1C4.5 6.5 4 9 4 12c0 4 3 8 5.5 8 1 0 1.5-.5 2.5-.5s1.5.5 2.5.5c2.5 0 5.5-4 5.5-8 0-3-.5-5.5-3.5-6C15 5.5 13.5 6 12 7z"/>',
    '<path d="M12 7c0-2 1-3.5 3-4"/>'
  ],
  // 跑步
  run: [
    '<circle cx="14.5" cy="5" r="2"/>',
    '<path d="M14 8l-3 4 4 2 2 4"/>',
    '<path d="M11 12l-4 1M13 14l-2 4-3 1"/>'
  ],
  // 调色板
  palette: [
    '<path d="M12 3a9 9 0 1 0 0 18c1.2 0 2-.8 2-1.8 0-.6-.2-1-.5-1.5-.3-.4-.5-.8-.5-1.2 0-.9.7-1.5 1.6-1.5H16a5 5 0 0 0 5-5c0-4-4-7-9-7z"/>',
    '<circle cx="7.5" cy="11" r="1"/>',
    '<circle cx="8" cy="15.5" r="1"/>',
    '<circle cx="12" cy="7.5" r="1"/>',
    '<circle cx="16" cy="10" r="1"/>'
  ],
  // 便签
  note: [
    '<path d="M5 4h14v11l-5 5H5z"/>',
    '<path d="M14 20v-5h5"/>',
    '<path d="M8 8h8M8 11.5h5"/>'
  ],
  // 药丸
  pill: [
    '<path d="M9.5 4.5a5 5 0 0 1 7.1 7.1l-5 5a5 5 0 0 1-7.1-7.1z"/>',
    '<path d="M8.5 8.5l7 7"/>'
  ],
  // 叶子
  leaf: [
    '<path d="M20 4c-9 0-16 4-16 12 0 2 .5 3.5 1.5 4.5C6.5 17 9 13.5 12 12c-2 2-4.5 5.5-5 9 8 0 13-4 13-17z"/>'
  ],
  // 太阳
  sun: [
    '<circle cx="12" cy="12" r="4"/>',
    '<path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M19.1 4.9l-1.8 1.8M6.7 17.3l-1.8 1.8"/>'
  ],
  // 靶子
  target: [
    '<circle cx="12" cy="12" r="8.5"/>',
    '<circle cx="12" cy="12" r="4.5"/>',
    '<circle cx="12" cy="12" r="1"/>'
  ],
  // 心
  heart: [
    '<path d="M12 20s-7-4.4-7-9.6C5 7.6 7 5.5 9.6 5.5c1.3 0 2.4.9 2.4.9s1.1-.9 2.4-.9C17 5.5 19 7.6 19 10.4 19 15.6 12 20 12 20z"/>'
  ]
};

const ORDER = ['fitness','book','water','stretch','moon','music','pen','apple','run','palette','note','pill','leaf','sun','target','heart'];

function svgOf(key, color) {
  const c = color || '#6366f1';
  const body = (PATHS[key] || PATHS.target).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
}

module.exports = { PATHS, ORDER, svgOf };
