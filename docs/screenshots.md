# 截图来源与复现

截图时间：**2026-12-22 至 2026-12-23**  
视口：**1440 × 900**  
主题：Discourse 深色配色  
页面介绍版本：**3.4.10**。Meta / OpenAI / Chrultrabook 的注入构建包为 3.4.10；Linux DO 使用真实浏览器中已安装的用户脚本（3.4.x 系列）。GitHub Releases / Greasy Fork / 脚本猫在当日均为 3.4.10。

| 站点 | 页面 | 原生截图 | 信息流截图 | 采集方式 |
| --- | --- | --- | --- | --- |
| LINUX DO | 开发调优分类页（`linux.do/c/develop/4`） | `assets/screenshots/linuxdo-native.webp` | `assets/screenshots/linuxdo-feed.webp` | 真实 Chrome 登录态；已启用用户脚本；同一分类页切换开关后截取；截图前通过站点控件关闭了自动回复政策横幅 |
| Discourse Meta | `/latest`（2026-12-22） | `assets/screenshots/meta-native.webp` | `assets/screenshots/meta-feed.webp` | 无头 Brave 159；注入构建包；深色配色模拟 |
| OpenAI Developer Community | `/`（2026-12-22） | `assets/screenshots/openai-native.webp` | `assets/screenshots/openai-feed.webp` | 无头 Brave 159；注入构建包；深色配色模拟 |
| Chrultrabook Forum | `/`（2026-12-22） | `assets/screenshots/chrultrabook-native.webp` | `assets/screenshots/chrultrabook-feed.webp` | 无头 Brave 159；注入构建包；深色配色模拟 |

## LINUX DO 截图的采集方式

无头浏览器访问 `https://linux.do/` 时会停在站点验证页，无法获取真实侧边栏。这两张截图来自本机已经登录的真实 Chrome，信息流状态由真实安装的用户脚本产生；没有对页面内容做合成或改写。截图对象为「开发调优」分类页，同一页面在切换用户脚本按钮后分别截取原生侧边栏与信息流面板。截图前，通过页面自带的「忽略此横幅」控件关闭了自动回复政策横幅。

## 复现其他三个站点

先在相邻目录构建用户脚本：

```sh
cd ../discourse-sidebar-feed-panel
npm run build
```

然后：

```sh
cd ../discourse-sidebar-feed-panel-presentation
node scripts/capture-screenshots.mjs --only meta
node scripts/capture-screenshots.mjs --only openai
node scripts/capture-screenshots.mjs --only chrultrabook
```

脚本用 DevTools Protocol 直接控制无头 Brave，不需要 npm 依赖。它会：

1. 以 1440 × 900、深色配色打开真实页面；
2. 等待 Discourse 侧边栏出现；
3. 截原图；
4. 注入构建包，模拟 GM API 并强制进入信息流模式；
5. 等列表出现后截信息流图，输出 WebP。

DOM 里的 GM 存储桩位于内存中，不写浏览器的真实脚本管理器存储。

## 截图里能看到什么

- LINUX DO：截图页面为「开发调优」分类页；原生侧边栏显示站点导航，信息流侧边栏显示开发调优分类、排序、全部/未读/已读与话题条目。
- Discourse Meta：左侧导航被替换为信息流面板；主列表和右侧栏内容保持不变。
- OpenAI Developer Community：主内容区保持原页面内容；侧边栏替换为包含排序、分类标签与话题列表的信息流面板。
- Chrultrabook Forum：信息流面板的分类标签来自站点自己的导航分类。

截图里的标题、头像、用户名与帖子内容是公开页面在当天的真实内容。它们不是产品的一部分，重新发布时请留意内容本身的许可与隐私。
