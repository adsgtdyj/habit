/**
 * habit 16 个习惯图标（单色线性 SVG，24×24 viewBox，stroke=currentColor 语义
 * —— 由 wxss 里的 background-image data URI 定色，跟随习惯色或固定色）。
 *
 * 生成方式：node habit-icons.js  →  产出 icon/habit-svg/<key>.svg（供预览）
 * 小程序端用 utils/store.js 的 habitIconSvg(key) 生成 inline data URI。
 */

const PATHS = {
  fitness: "<rect x=\"2\" y=\"9\" width=\"5\" height=\"7\" rx=\"1.6\"/><rect x=\"17\" y=\"9\" width=\"5\" height=\"7\" rx=\"1.6\"/><rect x=\"7\" y=\"7\" width=\"3\" height=\"11\" rx=\"1.4\"/><rect x=\"14\" y=\"7\" width=\"3\" height=\"11\" rx=\"1.4\"/><rect x=\"10\" y=\"11\" width=\"4\" height=\"2.6\" rx=\"1.2\"/>",
  book: "<path d=\"M11.2 6.2C9.4 5 7.4 4.4 4.6 4.4c-.9 0-1.6.7-1.6 1.6v10.4c0 .9.7 1.6 1.6 1.6 2.5 0 4.4.5 5.8 1.5.5.3 1.2.3 1.6 0V6.2z\"/><path d=\"M12.8 6.2C14.6 5 16.6 4.4 19.4 4.4c.9 0 1.6.7 1.6 1.6v10.4c0 .9-.7 1.6-1.6 1.6-2.5 0-4.4.5-5.8 1.5-.5.3-1.2.3-1.6 0V6.2z\"/>",
  water: "<path d=\"M12 2.6c3.6 4.4 6.6 7.6 6.6 11.2a6.6 6.6 0 1 1-13.2 0C5.4 10.2 8.4 7 12 2.6z\"/>",
  stretch: "<circle cx=\"12\" cy=\"4.6\" r=\"2.4\"/><rect x=\"10.6\" y=\"7.4\" width=\"2.8\" height=\"6.6\" rx=\"1.4\"/><rect x=\"5.4\" y=\"9.2\" width=\"4.4\" height=\"2.4\" rx=\"1.2\" transform=\"rotate(-20 7.6 10.4)\"/><rect x=\"14.2\" y=\"9.2\" width=\"4.4\" height=\"2.4\" rx=\"1.2\" transform=\"rotate(20 16.4 10.4)\"/><rect x=\"8.6\" y=\"14.2\" width=\"2.6\" height=\"7\" rx=\"1.3\" transform=\"rotate(14 9.9 17.7)\"/><rect x=\"12.8\" y=\"14.2\" width=\"2.6\" height=\"7\" rx=\"1.3\" transform=\"rotate(-14 14.1 17.7)\"/>",
  moon: "<path d=\"M20.6 14.8A9 9 0 0 1 9.2 3.4a9 9 0 1 0 11.4 11.4z\"/>",
  music: "<rect x=\"8.6\" y=\"5.2\" width=\"10.6\" height=\"2.6\" rx=\"1.3\"/><rect x=\"16.2\" y=\"5.2\" width=\"2.8\" height=\"11.6\" rx=\"1.4\"/><rect x=\"7.6\" y=\"5.2\" width=\"2.8\" height=\"11.6\" rx=\"1.4\"/><circle cx=\"7.6\" cy=\"17.4\" r=\"3.2\"/><circle cx=\"15.2\" cy=\"17.4\" r=\"3.2\"/>",
  pen: "<rect x=\"3.6\" y=\"3.4\" width=\"11.6\" height=\"13.2\" rx=\"2\"/><rect x=\"6.2\" y=\"6.2\" width=\"6.4\" height=\"1.4\" rx=\"0.7\" fill=\"#fff\"/><rect x=\"6.2\" y=\"8.8\" width=\"4.6\" height=\"1.4\" rx=\"0.7\" fill=\"#fff\"/><rect x=\"6.2\" y=\"11.4\" width=\"5.6\" height=\"1.4\" rx=\"0.7\" fill=\"#fff\"/><path d=\"M12.6 15.2l7.4-7.4a2 2 0 0 1 2.8 2.8l-7.4 7.4-4.6 1.2 1.8-4z\"/>",
  apple: "<path d=\"M11.2 6.6C9.9 5.6 8.6 5.1 7.3 5.1 4.9 5.1 3.6 7.2 3.6 10.4c0 4.6 3.2 9 5.8 9 1 0 1.5-.5 2.6-.5s1.6.5 2.6.5c2.6 0 5.8-4.4 5.8-9 0-3.2-1.3-5.3-3.7-5.3-1.3 0-2.6.5-3.9 1.5z\"/><path d=\"M12 6c0-2 1.2-3.8 3.4-4.4.4 1.8-.6 4.2-3.4 4.4z\"/>",
  run: "<circle cx=\"14.6\" cy=\"4.2\" r=\"2.4\"/><rect x=\"9.2\" y=\"7\" width=\"3\" height=\"7\" rx=\"1.5\" transform=\"rotate(22 10.7 10.5)\"/><rect x=\"10.4\" y=\"12.6\" width=\"2.8\" height=\"7.6\" rx=\"1.4\" transform=\"rotate(46 11.8 16.4)\"/><rect x=\"14.2\" y=\"12.6\" width=\"2.8\" height=\"7.6\" rx=\"1.4\" transform=\"rotate(-32 15.6 16.4)\"/><rect x=\"14.6\" y=\"8.2\" width=\"6.4\" height=\"2.4\" rx=\"1.2\" transform=\"rotate(-24 17.8 9.4)\"/><rect x=\"4.6\" y=\"9.4\" width=\"5.6\" height=\"2.4\" rx=\"1.2\" transform=\"rotate(28 7.4 10.6)\"/>",
  palette: "<rect x=\"3\" y=\"3\" width=\"18\" height=\"12.4\" rx=\"2\"/><rect x=\"5\" y=\"5\" width=\"14\" height=\"8.4\" rx=\"1\" fill=\"#fff\"/><path d=\"M12 15.4l-3.6 4.6h7.2z\"/>",
  note: "<path fill-rule=\"evenodd\" d=\"M5.2 3.6h13.6c1 0 1.8.8 1.8 1.8v9.2l-6.4 6.4H5.2c-1 0-1.8-.8-1.8-1.8V5.4c0-1 .8-1.8 1.8-1.8zM14.2 20v-3.6c0-.6.4-1 1-1H20v.4z\"/>",
  pill: "<path d=\"M9.6 3.4a5.4 5.4 0 0 1 7.6 7.6l-5.6 5.6a5.4 5.4 0 0 1-7.6-7.6z\"/>",
  leaf: "<path d=\"M20.8 3.2C11.2 3.2 4 7.6 4 15.6c0 2.1.6 3.6 1.6 4.7C6.8 16.4 9.4 13 12.6 11.4c-2.2 2.4-4.7 6-5.3 9.6 8.2.4 13.5-3.9 13.5-17.8z\"/>",
  sun: "<circle cx=\"12\" cy=\"12\" r=\"4.6\"/><rect x=\"11\" y=\"1.6\" width=\"2\" height=\"3.6\" rx=\"1\"/><rect x=\"11\" y=\"18.8\" width=\"2\" height=\"3.6\" rx=\"1\"/><rect x=\"1.6\" y=\"11\" width=\"3.6\" height=\"2\" rx=\"1\"/><rect x=\"18.8\" y=\"11\" width=\"3.6\" height=\"2\" rx=\"1\"/><rect x=\"11\" y=\"1.6\" width=\"2\" height=\"3.6\" rx=\"1\" transform=\"rotate(45 12 12)\"/><rect x=\"11\" y=\"18.8\" width=\"2\" height=\"3.6\" rx=\"1\" transform=\"rotate(45 12 12)\"/><rect x=\"1.6\" y=\"11\" width=\"3.6\" height=\"2\" rx=\"1\" transform=\"rotate(45 12 12)\"/><rect x=\"18.8\" y=\"11\" width=\"3.6\" height=\"2\" rx=\"1\" transform=\"rotate(45 12 12)\"/><rect x=\"11\" y=\"1.6\" width=\"2\" height=\"3.6\" rx=\"1\" transform=\"rotate(-45 12 12)\"/><rect x=\"11\" y=\"18.8\" width=\"2\" height=\"3.6\" rx=\"1\" transform=\"rotate(-45 12 12)\"/><rect x=\"1.6\" y=\"11\" width=\"3.6\" height=\"2\" rx=\"1\" transform=\"rotate(-45 12 12)\"/><rect x=\"18.8\" y=\"11\" width=\"3.6\" height=\"2\" rx=\"1\" transform=\"rotate(-45 12 12)\"/>",
  target: "<path fill-rule=\"evenodd\" d=\"M12 2.4a9.6 9.6 0 1 0 0 19.2 9.6 9.6 0 0 0 0-19.2zm0 3.4a6.2 6.2 0 1 1 0 12.4 6.2 6.2 0 0 1 0-12.4zm0 3.4a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6z\"/>",
  heart: "<path d=\"M12 20.8s-7.6-4.6-7.6-10.2C4.4 7.4 6.6 5.2 9.4 5.2c1.5 0 2.6.6 2.6.6s1.1-.6 2.6-.6c2.8 0 5 2.2 5 5.4 0 5.6-7.6 10.2-7.6 10.2z\"/>",
};

const ORDER = ["fitness","book","water","stretch","moon","music","pen","apple","run","palette","note","pill","leaf","sun","target","heart"];

function svgOf(key, color) {
  const c = color || "#6366f1";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${c}" fill-rule="evenodd">${PATHS[key]||PATHS.target}</svg>`;
}

module.exports = { PATHS, ORDER, svgOf };
