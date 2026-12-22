# Discourse Sidebar Feed Panel — 展示页

为 [`YsLtr/discourse-sidebar-feed-panel`](https://github.com/YsLtr/discourse-sidebar-feed-panel) 制作的独立展示页面。这个仓库只放展示页，不是用户脚本本身。

- 真实站点截图：LINUX DO、Discourse Meta、OpenAI Developer Community、Chrultrabook Forum，四个站点都同时展示原生侧边栏与安装后的信息流面板。
- 安装入口：GitHub Releases、Greasy Fork、脚本猫（ScriptCat），三个渠道都有一键安装按钮与复制链接。
- 完整说明：功能清单、问题与修正、Discourse API 调用、消息总线、Onebox 回落链、性能数据与证据边界。

![展示页桌面版首屏](docs/audit/desktop.webp)

## 本地预览

页面没有构建步骤，也没有 npm 依赖。需要 Node.js 22+（审计与截图脚本使用内置 WebSocket 直连 DevTools Protocol）：

```sh
npm run dev
# http://127.0.0.1:4173
```

也可以用任何静态文件服务器托管仓库根目录。线上部署时把 `index.html`、`styles.css`、`main.js`、`favicon.svg` 和 `assets/` 一起发布即可。

## 项目内容

| 部分 | 内容 |
| --- | --- |
| 真实站点对比 | 四个站点的原生 / 信息流并排截图；可切换站点、点击放大；放大层支持 Esc 与方向键 |
| 一键安装 | 三个安装渠道的直装 `.user.js` 链接、复制链接、脚本管理器入口、其他 Discourse 站点匹配说明 |
| 功能全览 | 原生侧边栏接管、排序与筛选、新活动与刷新、阅读位置、稍后再读、预览回落、异常话题、站点与语言 |
| 技术内幕 | 模块边界、刷新流程、八个「问题 → 修正」案例、API 调用清单、性能调优 |
| 边界与未决 | 已验证的证据与仍未确认的事项分开列出 |

## 文件结构

```text
.
├── index.html
├── styles.css
├── main.js
├── favicon.svg
├── assets/screenshots/       # 四个站点 × 原生/信息流，WebP
├── scripts/
│   ├── serve.mjs             # 无依赖静态服务器
│   ├── capture-screenshots.mjs # 读取用户脚本构建包，抓真实站点截图
│   └── audit.mjs             # 本地 UX / 可访问性 / 响应式检查
├── docs/
│   ├── UX-REVIEW.md          # 用户视角设计审查
│   ├── screenshots.md        # 截图来源、时间与复现方式
│   ├── audit/                # 审计时生成的桌面与移动端截图
│   └── audit-report.json     # 最近一次审计结果
└── LICENSE
```

## 截图来源

截图时间为 2026-12-22，视口 1440 × 900，页面使用深色配色。

- LINUX DO：真实 Chrome 登录态实拍，浏览器里已启用用户脚本；同一主题页的原生侧边栏与信息流面板成对截取。
- Discourse Meta、OpenAI Developer Community、Chrultrabook Forum：无头 Brave 159 加载真实站点，注入当前构建包并用本地的 GM 存储桩运行。
- 截图脚本读取相邻的 `../discourse-sidebar-feed-panel/dist/discourse-sidebar-feed-panel.user.js`，默认不修改原项目。细节和复现方式见 [docs/screenshots.md](docs/screenshots.md)。

## 设计与实现说明

页面视觉参考 Discourse 的深色主题：Inter 字体、`#1a1a1a` 表面、`#6568e6` 强调色、8px 圆角，以及 Discourse 论坛式的左侧目录。设计阶段调用了 `ui-ux-pro-max-skill` 的 `--design-system` 查询（关键词：browser extension productivity open source developer tool），得到「Product Demo + Features」结构、Flat Design、Inter 字体与低动效建议；随后按「Discourse 同款主题」的要求，把配色替换为实际论坛的深色变量。补充搜索覆盖了键盘焦点、模态焦点管理与前后对比展示。

实现上刻意保持简单：

- 纯静态 HTML/CSS/JS，无框架、无运行时依赖、无分析脚本。
- 截图全部为 WebP，首屏图 eager 加载，其余 lazy 加载；页面本身不请求外部字体或脚本。
- 站点切换用原生 button 的 tab 语义与 roving tabindex；大图用原生 `<dialog>`；列表与目录使用语义化 HTML。
- 不依赖 `overflow: hidden` 暴力裁切横向溢出；在 1440、1024、768、375、320 宽度实测无横向滚动。
- 复制按钮有 `navigator.clipboard` 与旧式 `execCommand` 回退，并通过 `role="status"` 区域播报。

## 审计

```sh
npm run dev          # 终端 1
npm run audit        # 终端 2；需要 Chrome / Chromium / Brave
```

审计脚本会：

- 在 1440、1024、768、375、320 宽度检查页面横向溢出；
- 验证四个站点标签、键盘左右键切换、图片放大层、Esc 关闭、焦点返回与剪贴板复制；
- 尝试下载并运行 axe-core 4.10.3（WCAG 2.0/2.1/2.2 A/AA 标签）；
- 生成 `docs/audit/desktop.webp`、`docs/audit/mobile.webp` 与移动端长页面截图。

最近一次结果（2026-12-22）：**axe-core 0 个违规、31 个通过、1 个无法自动判定**（半透明标签叠在截图上的对比度）。完整数据见 [docs/audit-report.json](docs/audit-report.json)；桌面与移动端视口审计图在 `docs/audit/`，移动端整页长图只写到 `/tmp` 供本地检查。用户视角的审查结论与修复记录见 [docs/UX-REVIEW.md](docs/UX-REVIEW.md)。

## 设计边界

- 页面固定为深色，与截图中的 Discourse 深色主题一致；没有做浅色主题切换，因为本页的视觉参考和截图都来自深色论坛。
- 不展示实时数据，也不伪造下载量、用户数或评分；版本号和安装地址在 2026-12-22 实际核对过。
- 页面内容基于用户脚本 3.4.10 的实现、README 和 `docs/` 中的契约；未验证的事项显式列在「边界与未决」，没有写成已证实结论。

## 许可

MIT。上游用户脚本同样使用 MIT。
