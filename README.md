# Paper Insight

AI 顶会论文的浏览与分析网站：ACL、EMNLP、NeurIPS、ICML、ICLR，2023 到 2026 年共 58,578 篇（NeurIPS 2026 截至 2026 年 12 月还没有上线）。

## 快速开始

```bash
npm run install:all   # 安装依赖
npm start             # 启动，浏览器打开 http://localhost:8000
```

第一次启动会先构建网页；之后源码或数据有更新时也会自动重新构建。端口可用环境变量 `PORT` 更换。

## 有什么

- **论文星图**：每篇论文是一颗星，内容越近离得越近。可以切换成地形看哪里密集，在任意两篇论文之间规划航线，并把航线存成海报。
- **思潮之河**：四年连成一条河，每个研究方向是一股水流，越宽占比越大。输入一个词，可以看它逐年的起落。
- **论文列表**：按方向、类别、年份筛选，中文词也能搜到英文题目。论文页有中英对照摘要、引用格式和内容相近的论文。
- **数据总览、词云、统计图表、会议日程、收藏和历史**。
- **留言板**：访客写给站长，站长选中的留言和回复会公开。

## 导入新论文

打开「馆藏」页，点「检查新论文」，或者打开自动导入。也可以用命令行：

```bash
node scripts/import.js              # 看看有哪些新会议录
node scripts/import.js --auto       # 全部导入，并重画星图
node scripts/import.js ICML 2026    # 只导入一卷；加 --file papers.bib 从本地文件导入
```

- 新论文来自各会议的官方会议录：ACL Anthology、PMLR、ICLR 和 NeurIPS 的 proceedings 网站。早先几年的 ICML、NeurIPS、ICLR 取自 OpenReview。
- 空间够的时候不会移除任何论文。超过上限（默认 1 GB，可以改）或磁盘快满时，才从最老的一年开始移除，移除前会先问你；打开了自动导入，就直接移除，不再问。
- 重画星图需要 Python 和 numpy、scipy、scikit-learn、numba。
- 导入只能在本机进行。在线网站的论文随 git 推送更新。

## 翻译

论文页可以把标题和摘要译成中文，「馆藏」页可以整卷翻译。默认使用 Google 翻译的公开接口，它不是正式服务，有些网络连不上。要更稳定、更准确，可以在项目根目录建一个 `.env`，填上任意兼容 OpenAI 格式的大模型接口：

```
TRANSLATE_API_URL=https://…/v1
TRANSLATE_API_KEY=…
TRANSLATE_MODEL=…
```

两种都不可用时，会改用浏览器自带的翻译（较新的 Chrome 和 Edge）。

## 管理后台

地址是 `/#/admin`。第一次在本机打开时设置账号和密码。

- **现场**：地球、来源、论文星图连成一幅图，每位访客是一束光，可以回放一天，也可以看实时。
- **访客**：访问量、来源网站、国家和地区、设备、最常读的论文、站内搜索词，可以导出表格。
- **留言**：回复、公开、归档、删除。
- **内容**：公告、推荐论文、论文修正和隐藏、会议日程。
- **设置**：改密码、记录保留多久、清除记录、开关留言。

访客统计不用 Cookie，不保存 IP，尊重浏览器的「请勿追踪」，访客也可以在用户中心关掉。

### 在线网站使用后台

本机的数据存在 `data/desk/`，不进 git，也不包括在线网站的访客。要让在线网站也能统计：

1. 在 Vercel 项目的 Storage 里接入 Upstash Redis，连接到这个项目。
2. 在 Settings 的 Environment Variables 里加上 `ADMIN_USER` 和 `ADMIN_PASSWORD`。
3. 重新部署，打开网站的 `/#/admin` 登录。

没有接入时，网站其余部分照常使用。

## 开发

```bash
npm start                     # API，端口 8000
cd client && npm run dev      # 网页热更新，端口 5173
npm run build                 # 类型检查并构建
python scripts/build_atlas.py # 论文数据变动后重画星图
node scripts/export-data.js   # 改了 reports/*.md 后更新 ACL 2025 的数据
```

```
client/src/          网页（Vue 3 + TypeScript + Vite，星图用原生 WebGL2）
client/public/data/  论文数据，每个会议每年一个文件
server/              本机服务：导入、翻译、后台
api/                 Vercel 函数：翻译、后台
reports/             ACL 2025 分类报告（Markdown）
scripts/             导入、导出、星图计算
```

推送到 `main` 后，Vercel 会自动构建并上线。
