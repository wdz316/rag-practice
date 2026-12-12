# 第 5 轮报告：首屏回归修复 + 真 3D WebGL 球体

## A. 首屏回归修复（1440×900 / 1280×800 / 390×844 先截后改，指标实测）

以第 4 轮的 `zh-desktop-flagship-home.png` 为基线，三处硬伤根源与修法：

1. **标题断行**：`.gi-home-copy` 上限 640px 装不下 74px 的 9 个中文字（≈650px+），
   两段 span 被迫折行。改为 copy 列加宽到 780px（玩家卡仍 640px 自限），
   标题字号 `clamp(46px, 4.9vw, 72px)`（1440 时 ≈70.6px，实测宽 ≈620px 单行）；
   ≥1141px 时 `white-space: nowrap` 兜底，<1140px 才允许两行。
   英文 26 字串单独一档 `clamp(30px, 2.8vw, 43px)`，同样单行（代价见诚实清单）。
2. **球体压导航**：盘面原来以负 top 顶进导航带（`top: clamp(-155px, -10.5vw, -95px)`）。
   改为 `top: 12px`（hero 盒在导航底边之下，盘顶实测 y=75px，导航底边 63px），
   并给页眉加自上而下的暗色渐隐遮罩
   `linear-gradient(180deg, rgba(4,6,18,.9), transparent)`（向下延伸 56px 保护导航行）。
3. **面板被推出首屏**：标题单行省回 ≈80px；再把 hero 上下边距 24/32→16/20，
   卡片 padding 24→20，面板 padding 24→20、说明行距 1.7→1.55。
   面板等高不再靠拉伸：排行封面改固定比例 `aspect-ratio: 1/2`（`flex:none`，
   不再撑满面板高），概览图高定 132px，donut 上限 128→112px。

实测（Playwright 量 bounding box）：1440×900 标题单行（两段 span 同 y）、
盘顶 75 > 导航底 63、三块面板头底边 y=510、面板区底边 831（整排进首屏）；
1280×800 同样单行、面板头底 499。手机 390×844 顺序、断行、chip 行与改前一致
（盘面移到导航之下作背景，不再压导航行）。
A 阶段三张截图先于 B 完成并自查通过，才开始 3D 改造。

## B. 真 3D 球体（WebGL 正交投影，手写 shader，无 three.js）

### 贴图来源与许可

`public/earth-night-equirect.webp`（3600×1800，248,766 字节 ≈ 243KB ≤ 800KB）：
NASA Earth Observatory **Black Marble**（Suomi NPP VIIRS 2016 城市灯复合，1km），
公有领域（PD-USGov，联邦政府作品无版权）。构建环境直连 NASA Earth Observatory
原图（任务所附 2012 文件）超时，故用 Wikimedia Commons 的同一 NASA 文件镜像
（[File:BlackMarble20161km.jpg](https://commons.wikimedia.org/wiki/File:BlackMarble20161km.jpg)，
43200×21600 等距柱状原图）下缩 3840 thumb 后转 webp。README 已写明来源与许可，
页脚署名同步去掉「美洲」字样。年份是 2016 不是任务参考链接的 2012，已如实登记。

### 渲染与交互（`src/components/home/GlobalHeat.tsx`）

- **着色器**：全屏四边形 + 片元手写正交反算。由盘面坐标 `(sx, sy, sz=√(1−r²))`
  按与 JS 投影互逆的公式解出 `(lat, lon)`，采样 `lon→u`、`lat→v`（`UNPACK_FLIP_Y`）。
  盘面半径占画布 92%，外圈在 shader 里算大气起辉（青色 alpha 在 30–60px 带内渐隐），
  另叠 CSS 层：1px 青白边（rim）+ 外发光晕。
- **光照关键参数**（`GLOBE_FRAGMENT_SHADER`）：暗部提亮 `col·1.35 + (0.012,0.020,0.045)`
  只救海洋/暗陆地；高亮区（城市灯，`smoothstep(0.45,0.95,lum)`）走 `col·1.18` 通道，
  不整体提亮到发白；柔和晨昏线用太阳方向 `normalize(0.75,0.38,0.45)` 的
  `exp(-|N·L|·5)` 暖带（强度 0.10）；边缘 `pow(1-sz, 2.2)` 菲涅尔青光 0.38 +
   limb 压暗 `0.72+0.28·sz`；右上日照侧淡蓝洗 0.10。
- **朝向与交互**：默认盘心 `(lon0, lat0) = (105°, 20°)` 朝向亚洲；拖拽旋转
  （`pointerdown/move/up` + capture，`cursor: grab/grabbing`，纬度钳 ±70°），
  松手后 2.2°/s 缓慢自转；悬停/聚焦/已有地区选中时暂停自转；
  **未拖拽前不自转**（盘面静止朝亚洲——移动的热点无法点击，Playwright
  稳定性检查会直接超时失败，实测如此后改为「松手后自转」字面语义）。
  点热点/chip/热力面板地区行 → 550ms ease-out/cubic 平滑转到该地区正面
  （经度走最短路径）；Esc/再点已选 → 转回亚洲默认。键盘 Enter 触发点击原生生效。
  `prefers-reduced-motion` 下不自转、跳转直达（实测 250ms 已到盘心）。
- **热点**：同一套 `(lat0, lon0)` 正交公式（`projectRegion(lat, lon, lat0, lon0)`，
  返回 `z` 与 `visible`），只有 `z = sin(lat0)sin(lat)+cos(lat0)cos(lat)cos(lon−lon0) > 0`
  （正面）才渲染，背面点 `display:none` 并退出 Tab 序；`<button>` 键盘可达，
  每帧精确定位（百分比，始终由同一公式得出，落点恒在采样像素的大陆上）。
  盘面直径收为画布 92% 的独立盒（`inset: 4%`），热点半径常量 `GLOBE_DISC_RADIUS_PCT = 46`。
  ≤1080px 仍是横排 chip 行（五点全显），顺序与改前一致。
- **球体尺寸**：`clamp(500px, 52vw, 700px)`。上限从 880 一路实测收小到 700，
  是为了让盘心（选中地区落点）落在面板上沿之上的可见带里——835px 时盘心被
  「游戏时长分布」面板盖住，745px 时贴边，700px 时欧洲大陆完整可见于面板上方。
- **性能**：DPR 上限 2，画布 CSS 尺寸 ≤900px 后再乘 DPR；
  `IntersectionObserver` 离开视野停 RAF，`visibilitychange` 页面隐藏停 RAF；
  纹理 3600×1800 非 POT，WebGL2 走 mipmap+Repeat 纹理接缝，WebGL1 回退
  ClampToEdge+Linear（无 mipmap）。

### 降级路径（实测过）

`getContext('webgl2')` → `'webgl'` → `'experimental-webgl'` 全失败、shader
编译/链接失败、纹理加载失败时，任一条都落回静态盘面
`earth-night-americas.webp`（原美洲烘焙图）+ 桌面 chip 横排（CSS
`.gi-home-hotspots.is-fallback`，与手机 chip 同规格）。
实测办法：Playwright `addInitScript` 桩掉 `getContext('webgl*')` 返回 null，
截图 `round5-fallback-zh-1440.png`：静态美洲盘面 + 五枚地区 chip，功能不丢。
另注意一个踩过的坑：canvas 是替换元素，仅给 `inset:-4.35%` 时盒子停在默认
300×150（曾渲染成顶角椭圆），须同时声明 `width/height: 108.7%`。

### 热点校准证据

- 默认态 1440：`round5-default-zh-1440.png`（亚洲朝向——中国灯火带在盘面右侧、
  亚洲点落在四川一带暗陆地上、欧洲点在左上边缘陆地上、北美/南美背面点不渲染）。
- 选中「欧洲」1440：`round5-europe-zh-1440.png`。点击欧洲点后动画把盘心转到
  (50°, 10°)，欧洲点落在盘心（程序读数 1126,425 = 盘心），脚下即欧洲灯火带
  （法/德一带的光簇在点正下方），北美点随之转到左上正面、南美点在左下、大洋洲背面隐藏。
- 键盘：Tab 聚焦欧洲点按 Enter，读数同上精确落在盘心，热力面板切到「欧洲」（脚本实测）。
- 1280×800：`round5-zh-1280x800.png`（标题单行、盘面与面板层级正常）。
- 手机：`zh-mobile-flagship-home.png`（顺序/chip 不变）。

## 验证清单

- `npm run verify`：66/66（新增断言：默认盘心必须是亚洲 (105,20)；五点以自身为盘心投影必为
  盘心 50/50；默认朝向下亚洲正面、北美/南美背面；WebGL2→WebGL1→贴图→降级→visibilitychange
  全在；导航遮罩与 ≥1141px 单行断点在；等距贴图 ≤800KB）。
- `npx tsc --noEmit --incremental false`：通过。
- `npm run build`：通过。
- `node scripts/acceptance.cjs`：145/145。live 导入按上轮办法：从主工作树
  `C:\Users\Lenovo\Documents\Default Project\gamer-identity\src\data\steam-live.local.json`
  复制入本工作树跑测，测后删除副本并复核源文件 SHA256 未变
  （417957B23F…F8B，跑前跑后一致）。
- 截图：`npm run screenshots` + `-- --zh` 全套重生成入仓，另有 `round5-*.png` 四张定稿证据图。

## 距离设计稿还差什么（诚实清单）

1. **英文标题比中文小一号**（43px 对 72px）：26 个西文字形要单行塞进同一列宽，
   只能降字号。视觉上英文首屏标题分量弱于参考稿。
2. **球体比参考稿小**（盘面上限 700px 盒、实际盘径 ≈644px）：为了让盘心不被
   三面板盖住（880px 时选中点在面板上）。右下出血感弱于参考图的大球压角构图。
3. **默认未拖拽时球体静止**：第一次打开没有＂活物＂的自转，拖一下松手后才慢转。
   这是为了让热点可点（移动目标实测点不到）的取舍。
4. **≤1080px（含手机）无拖拽旋转**：盘面只作背景，热点用 chip 行操作；
   规格的拖拽只在桌面盘面区生效（手机防滚动冲突）。
5. **晨昏线很弱**：shader 里有暖带但夜面贴图整体偏暗时几乎看不见，基本靠菲涅尔边缘光撑质感；
   也没有云层/大气散射分层。
6. **贴图年份 2016 非任务参考的 2012 文件**：NASA 直链在本环境超时，改用 Wikimedia 同源
   官方镜像；2048/3600 规格与体积达标，但不是同一帧数据。
7. **南美洲/大洋洲选中时盘心仍在面板上沿附近**：南美锚点 lat −15 为盘心投影，
   点落在盘心 y=425（面板上沿 457 之上 32px），证据可见但贴边；大洋洲默认背面时不可见，
   选中时盘心同位。
8. 降级路径只实测了「WebGL 不可用」一条（桩掉 getContext）；纹理 404、
   shader 编译失败两条只有代码分支，无自动化注入测试。

未做事项复核：无新入口（全页仍只有 hero 一颗 CTA，verify 有计数断言）、演示数据口径与
「演示数据」标签未动、demo 未引入档案页、分享/OG/Steam 导入/arc 规则未动、未 push、未部署。
