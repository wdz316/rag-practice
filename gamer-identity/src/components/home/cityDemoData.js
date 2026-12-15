/**
 * 地球演示城市数据（示例数据，仅首页第二屏地球与面板引用，不得进入档案页）。
 *
 * 12 座城市的真实经纬度；占比 / 示例玩家数 / 城市 Top3 全部由 128 款封面池
 * 的示例时长确定性派生（不另编一套数字）：城市各自按城市 index 从固定偏移表
 * CITY_TOP3_PICKS 于池内时长 Top8 中取 3 款（12 组三元组两两不同、城内不重复、
 * 按小时降序），城市权重 = 这 3 款在池内的小时和，归一化为占比（最大余数法，
 * 合计恰好 100%），因此 12 城占比有 8 种不同数值；示例玩家总数 = 池规模 × 12，
 * 城市玩家数 = 总玩家数 × 城市占比；未达到 HOME_CITY_MIN_PLAYERS 的城市由调用方
 * 过滤，不渲染到球上、不展示 0。
 */

export const CITY_SEEDS = [
  { id: 'shanghai', nameZh: '上海', nameEn: 'Shanghai', lat: 31.23, lon: 121.47 },
  { id: 'beijing', nameZh: '北京', nameEn: 'Beijing', lat: 39.9, lon: 116.4 },
  { id: 'chengdu', nameZh: '成都', nameEn: 'Chengdu', lat: 30.57, lon: 104.07 },
  { id: 'tokyo', nameZh: '东京', nameEn: 'Tokyo', lat: 35.68, lon: 139.69 },
  { id: 'seoul', nameZh: '首尔', nameEn: 'Seoul', lat: 37.57, lon: 126.98 },
  { id: 'singapore', nameZh: '新加坡', nameEn: 'Singapore', lat: 1.35, lon: 103.82 },
  { id: 'los-angeles', nameZh: '洛杉矶', nameEn: 'Los Angeles', lat: 34.05, lon: -118.24 },
  { id: 'new-york', nameZh: '纽约', nameEn: 'New York', lat: 40.71, lon: -74.01 },
  { id: 'london', nameZh: '伦敦', nameEn: 'London', lat: 51.51, lon: -0.13 },
  { id: 'paris', nameZh: '巴黎', nameEn: 'Paris', lat: 48.86, lon: 2.35 },
  { id: 'berlin', nameZh: '柏林', nameEn: 'Berlin', lat: 52.52, lon: 13.4 },
  { id: 'sao-paulo', nameZh: '圣保罗', nameEn: 'Sao Paulo', lat: -23.55, lon: -46.63 },
];

/**
 * 每个城市从池内时长 Top8 中取的 3 款下标（按城市 index 固定偏移）。
 * 12 组三元组两两不同（任意两城 Top3 组合不完全相同），城内 3 款不重复；
 * 这是全局常量表而非随机，保证刷新/服务端/客户端结果一致。
 */
export const CITY_TOP3_PICKS = [
  [0, 1, 2], // shanghai
  [0, 1, 3], // beijing
  [0, 2, 4], // chengdu
  [0, 3, 5], // tokyo
  [0, 4, 6], // seoul
  [1, 2, 5], // singapore
  [1, 3, 4], // los-angeles
  [1, 5, 7], // new-york
  [0, 5, 7], // london
  [2, 3, 6], // paris
  [2, 4, 7], // berlin
  [3, 6, 7], // sao-paulo
];

/**
 * 从 128 池派生 12 城数据（确定性、无随机）。
 * @param {Array<{appId:number,nameZh:string,nameEn:string,hours:number}>} wallGames
 * @param {number} totalPlayers
 * @param {number} minPlayers
 */
export function deriveCityDemoStats(wallGames, totalPlayers, minPlayers) {
  const topPool = [...wallGames]
    .filter((game) => game.hours > 0)
    .sort((a, b) => b.hours - a.hours || a.appId - b.appId)
    .slice(0, 8);
  const raw = CITY_SEEDS.map((seed, index) => {
    const offsets = CITY_TOP3_PICKS[index % CITY_TOP3_PICKS.length];
    const picks = offsets
      .map((offset) => topPool[offset % topPool.length])
      .sort((a, b) => b.hours - a.hours || a.appId - b.appId);
    const weight = picks.reduce((sum, game) => sum + game.hours, 0);
    return { seed, picks, weight };
  });
  const totalWeight = raw.reduce((sum, entry) => sum + entry.weight, 0);
  const exact = raw.map((entry) => (entry.weight / totalWeight) * 100);
  const shares = exact.map((value) => Math.floor(value));
  let remain = 100 - shares.reduce((sum, value) => sum + value, 0);
  const order = exact
    .map((value, index) => ({ index, frac: value - Math.floor(value) }))
    .sort((a, b) => b.frac - a.frac || a.index - b.index);
  for (let k = 0; k < remain; k += 1) shares[order[k % order.length].index] += 1;

  return raw.map((entry, index) => {
    const share = shares[index];
    const players = Math.max(1, Math.round((totalPlayers * share) / 100));
    const gameShares = entry.picks.map((game) => Math.round((game.hours / entry.weight) * 100));
    const diff = 100 - gameShares.reduce((sum, value) => sum + value, 0);
    gameShares[0] += diff;
    return {
      ...entry.seed,
      share,
      players,
      qualified: players >= minPlayers,
      games: entry.picks.map((game, gameIndex) => ({
        appId: game.appId,
        nameZh: game.nameZh,
        nameEn: game.nameEn,
        share: gameShares[gameIndex],
      })),
    };
  });
}

/**
 * 城市门槛过滤（可复用）：只有达到门槛的城市才展示，未达标的不显示、不显示 0。
 * @template {{players:number}} T
 * @param {T[]} cities
 * @param {number} minPlayers
 * @returns {T[]}
 */
export function filterQualifiedCities(cities, minPlayers) {
  return cities.filter((city) => city.players >= minPlayers && city.players > 0);
}
