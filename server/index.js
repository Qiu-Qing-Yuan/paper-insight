// ACL 2025 论文分析平台 - Node.js 服务器
// 用法: node server/index.js
// 然后在浏览器打开 http://localhost:8000

// 先检查依赖和网页构建，再加载 express
const SITE_DIR = require('./preflight')();

const express = require('express');
const compression = require('compression');
const path = require('path');
const chokidar = require('chokidar');
const DataCache = require('./cache');
const library = require('./library');
const desk = require('./desk');
const slim = require('./slim');
const { queryPapers, getFilterOptions } = require('./paginated');

const PORT = Number(process.env.PORT) || 8000;
const BASE = path.resolve(__dirname, '..');
const REPORTS_DIR = path.join(BASE, 'reports');

// 初始化缓存
const cache = new DataCache(REPORTS_DIR);

// Live Reload - SSE 客户端列表
const sseClients = [];

// 创建 Express 应用
const app = express();

// Gzip 压缩
app.use(compression());

// JSON 响应设置
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  next();
});

// ===== API 路由 =====

// GET /api/papers - 获取论文（支持分页查询）
app.get('/api/papers', (req, res) => {
  // 有分页参数时返回分页结果
  if (req.query.page || req.query.limit || req.query.category || req.query.subcategory || req.query.venue || req.query.search || req.query.sort) {
    const page = parseInt(req.query.page) || 1;
    const limit = Math.min(parseInt(req.query.limit) || 20, 100);
    const result = queryPapers({
      page, limit,
      category: req.query.category || '',
      subcategory: req.query.subcategory || '',
      venue: req.query.venue || '',
      search: req.query.search || '',
      sort: req.query.sort || '',
    });
    res.setHeader('Cache-Control', 'public, max-age=5');
    return res.json(result);
  }
  // 无参数时返回全部（兼容旧接口）
  const papers = cache.getPapers();
  res.setHeader('Cache-Control', 'public, max-age=5');
  res.json(papers);
});

// GET /api/filters - 获取筛选选项
app.get('/api/filters', (req, res) => {
  const options = getFilterOptions();
  res.json({ ...options, total: cache.getPapers().length });
});

// GET /api/paper?id=xxx - 获取单篇论文
app.get('/api/paper', (req, res) => {
  const paperId = req.query.id || '';
  const papers = cache.getPapers();
  const paper = papers.find(p => p.id === paperId);
  if (paper) {
    res.setHeader('Cache-Control', 'public, max-age=30');
    res.json(paper);
  } else {
    res.status(404).json({ error: 'Paper not found' });
  }
});

// GET /api/keywords?lang=en|zh&sub=xxx - 获取关键词
app.get('/api/keywords', (req, res) => {
  const lang = req.query.lang || 'en';
  const sub = req.query.sub || '';
  const kw = cache.getKeywords(lang, sub);
  res.setHeader('Cache-Control', 'no-cache');
  res.json(kw);
});

// GET /api/refresh - 清除缓存
app.get('/api/refresh', (req, res) => {
  cache.invalidate();
  res.json({ status: 'ok', message: '缓存已清除' });
});

// GET /api/progress - 获取加载进度
app.get('/api/progress', (req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.json(cache.progress);
});

// GET /api/translate?v=ICML-2026&id=xxx - 译一篇论文的标题和摘要
app.get('/api/translate', async (req, res) => {
  // 只给本站页面用，别的网站不能借这台电脑翻译
  if (req.headers['sec-fetch-site'] === 'cross-site') return res.status(403).json({ error: '只能在本站使用' });
  const [conf, year] = String(req.query.v || '').split('-');
  try {
    if (!library.CONFS.includes(conf)) return res.status(404).json({ error: '没有这个会议' });
    res.setHeader('Cache-Control', 'no-cache');
    res.json(await library.translatePaper(conf, Number(year), String(req.query.id || '')));
  } catch (e) {
    res.status(e.status === 404 ? 404 : 503).json({ error: e.message });
  }
});

// ===== 馆藏：各卷、容量、检查与导入 =====

/** 请求是否从运行服务的这台电脑、由本站页面发出 */
function isLocal(req) {
  const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);
  const near = /^(::1|::ffff:127\.|127\.)/.test(req.socket.remoteAddress || '');
  let ok = near && LOCAL.has((req.headers.host || '').replace(/:\d+$/, ''));
  try {
    if (req.headers.origin) ok = ok && LOCAL.has(new URL(req.headers.origin).hostname);
  } catch { ok = false; }
  return ok;
}
// 会改动论文数据的请求只接受本机发出的
function localOnly(req, res, next) {
  if (isLocal(req)) return next();
  res.status(403).json({ error: '只能在运行服务的这台电脑上操作' });
}
const act = fn => (req, res) => {
  try {
    fn(req, res);
    res.json(library.status());
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
};
const pickVolume = ({ conf, year, scope }) => {
  if (!library.CONFS.includes(conf)) throw new Error('没有这个会议');
  const y = Number(year);
  if (!Number.isInteger(y) || y < 1980 || y > new Date().getFullYear() + 1) throw new Error('年份不对');
  return { conf, year: y, scope: scope === 'all' || scope === 'main' ? scope : undefined };
};

// GET /api/library - 各卷大小、容量、设置、查到的新论文、导入进度
app.get('/api/library', (req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.json(library.status());
});

// POST /api/library/check - 到各会议官网看有没有新会议录
app.post('/api/library/check', localOnly, async (req, res) => {
  try {
    const { offline } = await library.check();
    if (offline) return res.status(502).json({ error: '连不上网，没有查到结果' });
    res.json(library.status());
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/library/import { items: [{ conf, year, scope }] } - 开始导入
app.post('/api/library/import', localOnly, express.json(), act(req => {
  const items = (req.body?.items || []).map(pickVolume);
  if (!items.length) throw new Error('没有选择要导入的会议');
  library.start(items);
}));

// POST /api/library/file?conf=&year= - 从用户提供的 .bib / .json / .xml 导入
app.post('/api/library/file', localOnly, express.text({ type: () => true, limit: '200mb' }), act(req => {
  if (typeof req.body !== 'string' || !req.body.trim()) throw new Error('文件是空的');
  library.start([{ ...pickVolume(req.query), text: req.body }]);
}));

// POST /api/library/confirm { ok } - 空间不够时，是否同意移除最老的年份
app.post('/api/library/confirm', localOnly, express.json(), act(req => library.confirm(req.body?.ok === true)));
app.post('/api/library/cancel', localOnly, act(() => library.cancel()));

// POST /api/library/translate { conf, year, abstracts } - 整卷翻译
app.post('/api/library/translate', localOnly, express.json(), act(req => library.startTranslate({ ...pickVolume(req.body || {}), abstracts: req.body?.abstracts === true })));

// PUT /api/library/settings { auto, limitMB }
app.put('/api/library/settings', localOnly, express.json(), act(req => library.setSettings(req.body || {})));

// ===== 管理后台：登录、访客、留言、内容。具体逻辑在 desk.js，在线版走 api/desk/[do].js =====
app.all('/api/desk/:do', express.json({ limit: '200kb' }), async (req, res) => {
  const out = await desk.handle({
    method: req.method, do: req.params.do, query: req.query, body: req.body, headers: req.headers,
    ip: req.socket.remoteAddress || '', local: isLocal(req), https: false,
  });
  res.removeHeader('Access-Control-Allow-Origin'); // 后台的内容不给别的网站读
  if (out.cookie) res.setHeader('Set-Cookie', out.cookie);
  res.setHeader('Cache-Control', out.cache);
  res.status(out.status).json(out.data);
});

// GET /api/events - SSE 实时推送（Live Reload）
app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  sseClients.push(res);
  req.on('close', () => {
    const idx = sseClients.indexOf(res);
    if (idx !== -1) sseClients.splice(idx, 1);
  });
});

// 广播 SSE 事件
function broadcast(event, data) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of sseClients) {
    client.write(msg);
  }
}

// ===== 静态文件服务 =====
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// 论文列表、摘要分片和词表由原始文件现算
app.use('/data', (req, res, next) => {
  const body = slim.pick(library.DATA, req.path);
  if (!body) return next();
  res.setHeader('Cache-Control', 'no-cache');
  res.type('json').send(body);
});

// 其余数据直接读 client/public/data/，导入新论文后不用重新构建网页
app.use('/data', express.static(library.DATA, { setHeaders: res => res.setHeader('Cache-Control', 'no-cache') }), (req, res) => {
  res.status(404).type('text').send('Not found');
});

app.use(express.static(SITE_DIR, {
  setHeaders(res, filePath) {
    // assets/ 下的文件名带哈希，内容变了名字就会变，可以长期缓存；其余每次向服务器确认
    const hashed = path.relative(SITE_DIR, filePath).startsWith('assets' + path.sep);
    res.setHeader('Cache-Control', hashed ? 'public, max-age=31536000, immutable' : 'no-cache');
  },
}));

// SPA fallback - 页面请求返回 index.html；缺失的数据或资源文件如实返回 404
app.get('*', (req, res) => {
  if (path.extname(req.path)) return res.status(404).type('text').send('Not found');
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(SITE_DIR, 'index.html'));
});

// ===== 启动服务器 =====
function main() {
  console.log('ACL 2025 论文分析平台 (Node.js)');
  console.log('='.repeat(50));

  // 预加载数据
  console.log('正在预加载数据...');
  const startTime = Date.now();
  const papers = cache.getPapers();
  const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);
  console.log(`  加载 ${papers.length} 篇论文 (${elapsed}s)`);

  console.log('关键词将在首次请求时加载');
  console.log('='.repeat(50));
  console.log(`数据来源: ${REPORTS_DIR}`);
  console.log(`静态文件: ${SITE_DIR}`);
  console.log('优化: 内存缓存 + Gzip压缩 + HTTP缓存 + 懒加载');
  console.log('修改 reports/*.md 后 /api 接口自动更新；网页直接读取 client/public/data/');
  console.log('='.repeat(50));

  const server = app.listen(PORT, () => {
    console.log(`服务器已启动，请在浏览器打开: http://localhost:${PORT}`);
    console.log('按 Ctrl+C 停止');
    library.schedule(msg => console.log(`[馆藏] ${msg}`));
    const tidy = () => desk.sweep().catch(e => console.error(`[后台] ${e.message}`));
    tidy();
    setInterval(tidy, 24 * 3600 * 1000).unref();

    // 监听 reports/ 文件变化，清除接口缓存并通知已连接的客户端
    const watcher = chokidar.watch(REPORTS_DIR, { ignoreInitial: true });
    watcher.on('all', (event, filePath) => {
      cache.invalidate();
      broadcast('reload', { file: path.relative(BASE, filePath) });
      console.log(`[live-reload] ${event}: ${path.relative(BASE, filePath)}`);
    });
  });

  server.on('error', (err) => {
    if (err.code !== 'EADDRINUSE') throw err;
    console.error(`\n端口 ${PORT} 已被占用。可能已经启动过一次；也可以设置环境变量 PORT 换一个端口。\n`);
    process.exit(1);
  });
}

main();
