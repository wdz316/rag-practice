/**
 * 封面墙格子 → 封面池下标映射（纯函数，verify 可直接导入测试）。
 *
 * 确定性洗牌（无随机）：桌面 12×10-1=119 格 ≤ 128 池时全墙唯一；
 * 手机 16×10-1=159 格 > 128 池时，128 个格子取不同下标，多出的 31 格只在
 * 首屏视口外复用（顶部两排 20 格 + 最底排 10 格 + 倒数第二排最右列 1 格），
 * 任意手机宽度（≤760）首屏可视区仍唯一，且每行内不重复。
 */

/**
 * @param {number} poolSize
 * @returns {number[]}
 */
export function shuffledPoolOrder(poolSize) {
  const order = Array.from({ length: poolSize }, (_, i) => i);
  let seed = 0x9e3779b9;
  for (let i = order.length - 1; i > 0; i -= 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = seed % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

/**
 * @param {number} rows
 * @param {number} cols
 * @param {number} emptyRow
 * @param {number} emptyCol
 * @param {number} poolSize
 * @returns {Map<string, number>}
 */
export function buildWallTileMap(rows, cols, emptyRow, emptyCol, poolSize) {
  const cells = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      if (r === emptyRow && c === emptyCol) continue;
      cells.push({ r, c });
    }
  }
  const order = shuffledPoolOrder(poolSize);
  /** @type {Map<string, number>} */
  const map = new Map();
  if (cells.length <= poolSize) {
    cells.forEach(({ r, c }, i) => map.set(`${r}-${c}`, order[i]));
    return map;
  }
  const need = cells.length - poolSize;
  const repeat = new Set();
  const addRepeat = (r, c) => {
    if (repeat.size >= need || r < 0 || r >= rows || c < 0 || c >= cols) return;
    if (r === emptyRow && c === emptyCol) return;
    repeat.add(`${r}-${c}`);
  };
  for (let c = 0; c < cols; c += 1) {
    addRepeat(0, c);
    addRepeat(1, c);
  }
  for (let c = 0; c < cols; c += 1) addRepeat(rows - 1, c);
  // 剩余 1 格放在倒数第二排最右列（任何手机宽度可视列为 0–7，col9 始终在视口外）。
  for (let c = cols - 1; c >= 4 && repeat.size < need; c -= 1) addRepeat(rows - 2, c);

  let uniqueIdx = 0;
  for (const { r, c } of cells) {
    const key = `${r}-${c}`;
    if (repeat.has(key)) continue;
    map.set(key, order[uniqueIdx]);
    uniqueIdx += 1;
  }
  for (const { r, c } of cells) {
    const key = `${r}-${c}`;
    if (!repeat.has(key)) continue;
    let tr = (r + 8) % rows;
    if (tr === emptyRow) tr = (tr + 1) % rows;
    map.set(key, map.get(`${tr}-${c}`) ?? order[(r * cols + c) % poolSize]);
  }
  return map;
}
