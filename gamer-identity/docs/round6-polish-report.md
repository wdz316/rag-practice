# 第 6 轮报告：收尾（黑方块 / 方形光晕 / 盘心贴面板 / 日期截断）

## 1. 画布黑方块 → 圆外全透明

- WebGL 上下文（webgl2 / webgl / experimental 三条路径）统一加
  `premultipliedAlpha: false`（与既有 `alpha: true` 并列），绘图缓冲按
  未预乘值合成，透明圆外不再被当作不透明黑底呈现
  （`src/components/home/GlobalHeat.tsx`）。
- 片元着色器：圆外（`r2 > 1.0`）直接输出 `vec4(0.0)`，删除原 30–60px
  青色起辉带；盘面边缘保留 1px alpha 抗锯齿
  （`1.0 - smoothstep(0.99, 1.0, rim)`），圆外仍恒为 0。
- `.gi-home-globe-canvas` 加 `border-radius: 50%` 兜底裁剪
  （`src/app/aurora.css`）。九张截图中球体周围无任何矩形边界。

## 2. 方形大气光晕 → 圆形遮罩

- 起辉层 `.gi-home-globe-atmo` 原本靠 `filter: blur(48px)` 外扩，被滤镜区
  （元素盒外扩约 10%）切成方角。改法：盒子由 `inset: -7%` 放大到 `-14%`，
  并加径向遮罩 `mask-image: radial-gradient(circle closest-side,
  #000 70%, transparent 97%)`（含 `-webkit-` 前缀），让光晕在触及盒边前
  已径向淡出到零；`border-radius: 50%` 保留。截图中发光只沿盘沿呈圆形
  晕染，角落无方形轮廓。

## 3. 选中地区居中 + 盘心上移

先实测再改：脚本轮询读数证明原旋转目标本就精确——桌面点击欧洲后
热点 dx/dy = 0（动画目标即 `REGION_GEO[selection]` 的
`(lat0, lon0)`，容差 ±3px 远优于 ±5° 要求，verify 中已有断言守卫），
真正的毛病是几何位置：1440 下盘心 y=424.9、面板顶 y=456.8，仅 31.9px，
选中标签底边（盘心 +41.7px）压进面板约 10px。

- `.gi-home-art` 与 `.gi-home-hotspots` 同步：`top: 12px → -32px`，
  盘心上移 44px；宽度上限 `clamp(500px, 52vw, 700px) → 740px`
  （1440 下盘径 644→681px，+40px，在建议的 40–80px 内；1280 宽下
  52vw=666px 不触上限，盘径保持 612px；手机端有独立媒体查询，未动）。
- 实测结果（截图脚本输出）：1440 盘心→面板顶 gap 31.9→55.9px，选中
  标签底边距面板顶约 14px；1280 gap 82.7px。盘面顶点相对导航底边
  -2.4px（1440）/-5.4px（1280），仅在导航条与工具区之间的空槽处擦到
  条带底缘，截图中不压任何文字（页眉原有暗渐隐遮罩覆盖）。
- 欧洲截图：热点落在欧洲大陆灯火带上、标签完整悬在面板上方；
  大洋洲截图：澳洲陆块在盘心附近，热点落在陆地上。

## 4. 排行榜日期截断

- `formatDateCompact` 改为月日短格式 `11.28`（原 `2026.11.28` 在五列
  封面宽度下被截为 `2026.11.2…`）；完整日期（含年份）仍由既有的
  hover `title`（`recentLastPlayed` + `formatDate`  locale 长格式）给出，
  未丢失任何信息（`src/domain/format.js`、`src/components/HomeView.tsx`
  的 title 绑定原样保留）。
- 同步更新门禁：`verify/run.cjs` 的紧凑日期期望值；`scripts/acceptance.cjs`
  的「ranked game shows when it was last played」改为断言可见短日期
  `\d{2}\.\d{2}` 且 title 含四位年份。

## 附带修复：上下文丢失空盘

取证时发现软件 GL 在连续抓拍读回压力下会丢 WebGL 上下文
（控制台 `CONTEXT_LOST_WEBGL`），此时画布清零、盘面只剩 CSS 光晕——
真实浏览器在 GPU 复位/上下文过多时同样可能。加
`webglcontextlost` 监听：停 RAF 并降级到既有静态盘 + chip 行
（`GlobalHeat.tsx`，verify 有断言）。

## 验证清单

- `npm run verify`：66/66（新增/更新断言：三路径
  `premultipliedAlpha: false`、圆外 `vec4(0.0)`、canvas 圆形裁剪、
  atmo 圆形遮罩、旋转目标即地区坐标、双盒 `top: -32px` 与 740px
  同步、contextlost 降级、短日期格式）。
- `npx tsc --noEmit --incremental false`：通过。
- `npm run build`：通过。
- `node scripts/acceptance.cjs`：145/145。live 导入按上轮办法：
  主工作树 `steam-live.local.json` 复制入本工作树跑测，测后删除副本，
  源文件 SHA256 跑前跑后一致
  （417957B23F…F8B）。acceptance 与截图均对生产构建（`next start`）运行；
  dev server 因本机 HMR 跨源限制未用于取证。
- 截图：新增 `scripts/home-globe-screenshots.cjs`（含盘面非空校验、
  居中轮询断言、软件 GL 上下文丢失后整页重载兜底），产出 9 张入仓：
  `round6-{default,europe,oceania}-zh-{1440x900,1280x800,390x844}.png`。
  桌面端选中态脚本断言 |dx|,|dy| ≤ 3px；手机端断言 chip 选中态。
  九张均已逐张目检：无方块、无截断日期、热点落在大陆上。

## 诚实清单

1. 着色器内的起辉带已删，发光完全由 CSS rim 边框 + 遮罩光晕承担；
   盘沿只有 1px 抗锯齿圈，DPR=1 时边缘略硬，rim 边框恰盖在盘沿上，
   截图不可见，但严格对比仍能看出。
2. 地区锚点仍是大陆级近似坐标（非城市）：欧洲点落在德/法灯火带边缘，
   大洋洲点落在北领地沙漠边缘、澳洲陆块在其下方，面板遮住悉尼/墨尔本
   的灯火（盘心本身在面板顶之上可见带内）。
3. 手机端仍是 chip 行操作、无拖拽（已知取舍，保留）；选中 chip 的
   首字被圆点图标轻微覆盖是既有版式，本轮未动。
4. 取证用的无头软件 GL 会在连续抓拍后丢上下文，截图脚本靠
   「整页重载直选」兜底（1440 大洋洲即走此路径）；真实 GPU 浏览器
   未在本次环境复测，建议协调者真机抽查一次大洋洲选中态。
5. 球体在 1440 下 +40px（盘径 681px），1280 与手机尺寸未变；
   盘面顶点进入导航条底缘 2–5px（空槽处），若真机上觉得贴边，
   回退 `top: -32px → -24px` 即可（标签间距 14px→6px）。

未做事项复核：无新入口（verify 计数断言仍在）、演示数据口径与标签
未动、share/OG/Steam 导入未动、未 push、未部署。
