// 馆藏：查看各卷、检查新论文、导入、空间不足时淘汰最老的一年。
// 数据就是 client/public/data/ 下的文件，网页直接读取；设置和下载到一半的内容放在 data/library/（不进 git）。

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { SOURCES, readFile } = require('./sources');
const { categorize } = require('./classify');
const zh = require('./translate');

const BASE = path.resolve(__dirname, '..');
const DATA = process.env.PAPER_DATA_DIR ? path.resolve(process.env.PAPER_DATA_DIR) : path.join(BASE, 'client', 'public', 'data');
const STATE = process.env.PAPER_STATE_DIR ? path.resolve(process.env.PAPER_STATE_DIR) : path.join(BASE, 'data', 'library');
const CONFS = Object.keys(SOURCES);
const MB = 1024 * 1024;
const DAY = 24 * 3600 * 1000;
/** 磁盘至少留出这么多，不把用户的盘写满 */
const RESERVE = 500 * MB;

const DEFAULTS = { auto: false, limitMB: 1024, checkedAt: null, found: [] };
/** 默认的收录范围与往年一致：ACL 收全部栏目，EMNLP 只收主会 */
const DEFAULT_SCOPE = { ACL: 'all', EMNLP: 'main' };

const keyOf = (conf, year) => `${conf}-${year}`;
const volumeFile = (conf, year) => path.join(DATA, conf === 'ACL' && year === 2025 ? 'papers.json' : `external-${conf}-${year}.json`);
const zhFile = (conf, year) => path.join(DATA, 'zh', `${conf}-${year}.json`);
const sizeOf = f => fs.statSync(f, { throwIfNoEntry: false })?.size || 0;

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

/** 先写临时文件再改名：中途断电或空间写满时，原来的文件不会坏 */
function writeFile(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  try {
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, file);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

/** 按修改时间缓存解析结果，避免每次轮询都重读几兆文件 */
const parsed = new Map();
function cachedJson(file, fallback) {
  const at = fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs;
  if (!at) return fallback;
  const hit = parsed.get(file);
  if (hit?.at === at) return hit.data;
  const data = readJson(file, fallback);
  parsed.delete(file);
  parsed.set(file, { at, data });
  if (parsed.size > 24) parsed.delete(parsed.keys().next().value);
  return data;
}

// ===== 设置 =====
const settingsFile = path.join(STATE, 'settings.json');
let settings = { ...DEFAULTS, ...readJson(settingsFile, {}) };
function saveSettings(patch) {
  settings = { ...settings, ...patch };
  writeFile(settingsFile, JSON.stringify(settings, null, 2));
}

// ===== 各卷与容量 =====
const conferencesFile = () => path.join(DATA, 'conferences.json');

function volumes() {
  const known = new Map(readJson(conferencesFile(), []).flatMap(c => c.entries.map(e => [e.key, e.paperCount])));
  const names = fs.existsSync(DATA) ? fs.readdirSync(DATA) : [];
  return names.map(f => (f === 'papers.json' ? ['ACL', 2025] : (m => m && [m[1], +m[2]])(f.match(/^external-([A-Za-z]+)-(\d{4})\.json$/))))
    .filter(v => v && CONFS.includes(v[0]))
    .map(([conf, year]) => ({
      conf, year, bytes: sizeOf(volumeFile(conf, year)) + sizeOf(zhFile(conf, year)),
      count: known.get(keyOf(conf, year)) ?? readJson(volumeFile(conf, year), []).length, zh: zhCount(conf, year),
    }))
    .sort((a, b) => a.year - b.year || CONFS.indexOf(a.conf) - CONFS.indexOf(b.conf));
}

function treeSize(dir) {
  let n = 0;
  for (const e of fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []) {
    n += e.isDirectory() ? treeSize(path.join(dir, e.name)) : sizeOf(path.join(dir, e.name));
  }
  return n;
}

function capacity() {
  let free = Infinity;
  try {
    const s = fs.statfsSync(DATA);
    free = Number(s.bavail) * Number(s.bsize);
  } catch { /* 老版本 Node 或特殊文件系统查不到剩余空间，只看上限 */ }
  return { used: treeSize(DATA), limit: settings.limitMB * MB, free, reserve: RESERVE };
}

/**
 * 放下 bytes 这么多新数据需要移除哪些年份。空间够就一年也不动；不够才从最老的一年开始，移到刚好够为止。
 * 正在导入的年份和比它更新的年份永远不动。返回 null 表示全部移除也放不下。
 */
function planEviction(bytes, year, { vols, cap }) {
  let room = Math.min(cap.limit - cap.used, cap.free - cap.reserve);
  const out = [];
  if (room >= bytes) return out;
  for (const y of [...new Set(vols.map(v => v.year))].sort((a, b) => a - b)) {
    if (y >= year) break;
    out.push(y);
    room += vols.filter(v => v.year === y).reduce((n, v) => n + v.bytes, 0);
    if (room >= bytes) return out;
  }
  return null;
}

function evict(years) {
  for (const v of volumes().filter(v => years.includes(v.year))) {
    fs.rmSync(volumeFile(v.conf, v.year), { force: true });
    fs.rmSync(zhFile(v.conf, v.year), { force: true });
  }
}

/** 已经译好多少篇：[标题, 摘要]。ACL 2025 的摘要译文自带在 papers.json 里 */
function zhCount(conf, year) {
  const list = Object.values(cachedJson(zhFile(conf, year), {})), own = conf === 'ACL' && year === 2025;
  return [list.filter(z => z[0]).length, own ? cachedJson(volumeFile(conf, year), []).filter(p => p.abstract_zh).length : list.filter(z => z[1]).length];
}

/** 会议目录按实际存在的文件重写；zh 表示有译文文件可读 */
function writeConferences(counts = {}) {
  const vols = volumes();
  const next = readJson(conferencesFile(), []).map(c => {
    const entries = vols.filter(v => v.conf === c.id).map(v => ({ year: v.year, key: keyOf(v.conf, v.year), paperCount: counts[keyOf(v.conf, v.year)] ?? v.count, status: 'ready', ...(sizeOf(zhFile(v.conf, v.year)) ? { zh: true } : {}) }));
    return { ...c, years: entries.map(e => e.year), entries };
  });
  writeFile(conferencesFile(), JSON.stringify(next));
}

// ===== 检查新论文 =====
let checking = null;
/** 每个会议从现有最新一年的下一年查到今年 */
function check() {
  checking ||= (async () => {
    const vols = volumes(), now = new Date().getFullYear(), wanted = [];
    for (const conf of CONFS) {
      const own = vols.filter(v => v.conf === conf).map(v => v.year);
      for (let y = own.length ? Math.max(...own) + 1 : now; y <= now; y++) wanted.push({ conf, year: y });
    }
    const found = await Promise.all(wanted.map(async w => {
      const site = SOURCES[w.conf].site;
      try {
        return { ...w, site, ...(await SOURCES[w.conf].check(w.year)) };
      } catch (e) {
        return { ...w, site, ready: false, error: e.message };
      }
    }));
    // 全部连不上时保留上次的结果，不把「没网」当成「没有新论文」
    const offline = found.length > 0 && found.every(f => f.error);
    if (!offline) saveSettings({ found, checkedAt: new Date().toISOString() });
    return { found, offline };
  })().finally(() => { checking = null; });
  return checking;
}

// ===== 翻译 =====
// 译文文件：{ 论文编号: [标题, 摘要] }，缺的一项是空串
function saveZh(conf, year, add) {
  const file = zhFile(conf, year), first = !sizeOf(file), all = readJson(file, {});
  for (const [id, [title, abstract]] of Object.entries(add)) all[id] = [title || all[id]?.[0] || '', abstract || all[id]?.[1] || ''];
  writeFile(file, JSON.stringify(all));
  if (first) writeConferences();
}

/** 可以被取消打断的等待 */
const pause = (ms, signal) => new Promise((ok, no) => {
  const stop = () => { clearTimeout(t); no(new Error('已取消')); };
  const t = setTimeout(() => { signal.removeEventListener('abort', stop); ok(); }, ms);
  if (signal.aborted) stop();
  else signal.addEventListener('abort', stop, { once: true });
});

const pending = new Map();
/** 译一篇。译过的直接返回，同一篇同时被请求多次只译一次 */
function translatePaper(conf, year, id) {
  const paper = cachedJson(volumeFile(conf, year), []).find(p => p.id === id);
  if (!paper) return Promise.reject(Object.assign(new Error('没有找到这篇论文'), { status: 404 }));
  const had = cachedJson(zhFile(conf, year), {})[id] || ['', ''];
  const title = had[0], abstract = had[1] || paper.abstract_zh || '';
  if (title && (abstract || !paper.abstract_en)) return Promise.resolve({ title, abstract, by: null });
  const key = `${conf}-${year}/${id}`;
  if (!pending.has(key)) {
    pending.set(key, (async () => {
      const ask = [!title && paper.title, !abstract && paper.abstract_en].filter(Boolean);
      const { zh: got, by } = await zh.translate(ask);
      const out = { title: title || got[0], abstract: abstract || (paper.abstract_en ? got[got.length - 1] : ''), by };
      saveZh(conf, year, { [id]: [out.title, out.abstract] });
      return out;
    })().finally(() => pending.delete(key)));
  }
  return pending.get(key);
}

/** 整卷翻译。每译好一批就存盘，中断后再开始会接着没译的往下 */
function startTranslate({ conf, year, abstracts = false }) {
  if (busy()) throw new Error('上一个任务还没有结束');
  if (!sizeOf(volumeFile(conf, year))) throw new Error(`还没有导入 ${conf} ${year}`);
  control = new AbortController();
  const { signal } = control;
  const mine = job = { kind: 'zh', state: 'running', items: [{ conf, year, state: 'running' }], at: 0, current: 0, total: 0, message: abstracts ? '翻译标题和摘要' : '翻译标题', startedAt: Date.now() };
  const done = (async () => {
    const had = readJson(zhFile(conf, year), {});
    const todo = readJson(volumeFile(conf, year), []).flatMap(p => [
      !had[p.id]?.[0] && { id: p.id, k: 0, en: p.title },
      abstracts && !had[p.id]?.[1] && !p.abstract_zh && p.abstract_en && { id: p.id, k: 1, en: p.abstract_en },
    ].filter(Boolean));
    mine.total = todo.length;
    let add = {}, dirty = 0;
    const flush = () => {
      if (!dirty) return;
      const cap = capacity();
      if (cap.used > cap.limit || cap.free < cap.reserve) throw new Error('空间不够，译文没有继续保存。请调高上限');
      saveZh(conf, year, add);
      add = {}; dirty = 0;
    };
    try {
      for (let i = 0; i < todo.length;) {
        const part = todo.slice(i, i + (todo[i].k ? 1 : 2) * zh.batchSize());
        const { zh: got } = await zh.translate(part.map(t => t.en), { signal });
        part.forEach((t, j) => { (add[t.id] ||= ['', ''])[t.k] = got[j]; });
        dirty += part.length;
        i += part.length;
        mine.current = i;
        if (dirty >= 200) flush();
        await pause(zh.gap(), signal);
      }
    } finally {
      flush();
    }
    Object.assign(mine.items[0], { state: 'done', count: todo.length });
    Object.assign(mine, { state: 'done', message: '完成' });
  })().catch(e => {
    Object.assign(mine, { state: e.message === '已取消' ? 'cancelled' : 'error', message: e.message });
    mine.items[0].error = e.message;
  }).finally(() => { mine.endedAt = Date.now(); });
  return { job: mine, done };
}

// ===== 导入 =====
const busy = () => job && ['running', 'confirm'].includes(job.state);
let job = null, control = null, answer = null;
const jobView = () => job && { ...job };

/** 已下载的摘要存下来，中断后接着下 */
function partial(conf, year) {
  const file = path.join(STATE, `partial-${conf}-${year}.json`);
  const kept = readJson(file, {});
  let dirty = 0;
  const flush = () => { if (dirty) { writeFile(file, JSON.stringify(kept)); dirty = 0; } };
  const have = id => kept[id];
  have.save = (id, text) => {
    if (!text || kept[id]) return;
    kept[id] = text;
    if (++dirty >= 200) flush();
  };
  return { have, flush, clear: () => fs.rmSync(file, { force: true }) };
}

function finishPapers(list, conf, year) {
  const seen = new Set();
  return list.filter(p => p.title && !seen.has(p.id) && seen.add(p.id)).map(p => {
    const [category, subcategory] = categorize(p.title, p.abstract_en || '');
    const { id, title, authors, venue, abstract_en = '', abstract_zh = '', pdf_url = '', page_url } = p;
    return { id, title, authors, venue, abstract_en, abstract_zh, pdf_url, ...(page_url ? { page_url } : {}), source: conf, year, category, subcategory };
  });
}

/** 把一卷论文写进馆藏；空间不够时先问（手动）或直接按规则淘汰（自动） */
async function store(papers, conf, year, { ask }) {
  const text = JSON.stringify(papers), file = volumeFile(conf, year);
  // 星图数据大约是论文数据的 7%，一并算进去
  const bytes = Math.ceil(Buffer.byteLength(text) * 1.07) - sizeOf(file);
  const vols = volumes(), cap = capacity();
  const years = planEviction(bytes, year, { vols, cap });
  if (!years) {
    throw new Error(`空间不够：${conf} ${year} 需要 ${(bytes / MB).toFixed(0)} MB，把更早的年份全部移除也放不下。请调高上限或清理磁盘`);
  }
  if (years.length) {
    if (ask) {
      Object.assign(job, { state: 'confirm', evict: years, need: bytes, message: '空间不够，等待确认' });
      const ok = await new Promise(r => { answer = r; });
      answer = null;
      if (!ok) throw new Error('已取消');
      job.state = 'running';
    }
    evict(years);
    job.evicted = [...(job.evicted || []), ...years];
  }
  writeFile(file, text);
  writeConferences({ [keyOf(conf, year)]: papers.length });
}

/**
 * items: [{ conf, year, scope?, text? }]，text 是用户自己提供的文件内容。
 * 立即返回，进度从 status() 里看。
 */
function start(items, { ask = true, atlas = true } = {}) {
  if (busy()) throw new Error('上一个任务还没有结束');
  control = new AbortController();
  const { signal } = control;
  job = { state: 'running', items: items.map(({ conf, year }) => ({ conf, year, state: 'wait' })), at: 0, current: 0, total: 0, message: '准备中', startedAt: Date.now(), failed: [] };
  const mine = job;
  const progress = (current, total, message) => Object.assign(mine, { current, total, message });

  const done = (async () => {
    let added = 0;
    for (const [i, item] of items.entries()) {
      const { conf, year } = item, row = mine.items[i], keep = partial(conf, year);
      mine.at = i;
      row.state = 'running';
      try {
        const raw = item.text
          ? readFile(item.text)
          : await SOURCES[conf].fetch(year, { scope: item.scope || DEFAULT_SCOPE[conf] || 'main', progress, signal, have: keep.have });
        const papers = finishPapers(raw, conf, year);
        if (!papers.length) throw new Error(item.text ? '文件里没有论文' : '官方会议录还没有上线');
        progress(papers.length, papers.length, '保存');
        await store(papers, conf, year, { ask });
        keep.clear();
        Object.assign(row, { state: 'done', count: papers.length });
        added++;
        saveSettings({ found: settings.found.filter(f => !(f.conf === conf && f.year === year)) });
      } catch (e) {
        keep.flush();
        if (signal.aborted || e.message === '已取消') throw new Error('已取消');
        Object.assign(row, { state: 'error', error: e.message });
      }
    }
    if (added && atlas) await buildAtlas(progress, signal, mine);
    Object.assign(mine, { state: added ? 'done' : 'error', message: added ? '完成' : mine.items.find(r => r.error)?.error || '没有导入任何论文' });
  })().catch(e => {
    Object.assign(mine, { state: e.message === '已取消' ? 'cancelled' : 'error', message: e.message });
  }).finally(() => { mine.endedAt = Date.now(); });
  return { job: mine, done };
}

function confirm(ok) {
  answer?.(ok);
}

function cancel() {
  control?.abort();
  answer?.(false);
}

/** 重算星图。没有 Python 环境时跳过，论文照样可以浏览 */
function buildAtlas(progress, signal, target) {
  const script = path.join(BASE, 'scripts', 'build_atlas.py');
  const run = cmd => new Promise(resolve => {
    const child = spawn(cmd, [script], { env: { ...process.env, PAPER_DATA_DIR: DATA, PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' }, windowsHide: true, signal });
    let tail = '';
    child.stdout.on('data', d => {
      const line = String(d).trim().split('\n').pop().replace(/^\[.*?\]\s*/, '');
      progress(0, 0, `重画星图：${line.slice(0, 40)}`);
    });
    child.stderr.on('data', d => { tail = (tail + d).slice(-600); });
    child.on('error', e => resolve({ missing: e.code === 'ENOENT', tail: e.message }));
    child.on('close', code => resolve({ code, tail }));
  });
  progress(0, 0, '重画星图');
  return (async () => {
    for (const cmd of process.platform === 'win32' ? ['python', 'py'] : ['python3', 'python']) {
      const r = await run(cmd);
      if (signal?.aborted) throw new Error('已取消');
      if (r.code === 0) return;
      if (r.missing) continue;
      const lib = (r.tail.match(/No module named '([^']+)'/) || [])[1];
      target.atlasError = lib ? `星图没有更新：Python 缺少 ${lib}。运行 pip install numpy scipy scikit-learn numba 后重试` : `星图没有更新：${r.tail.trim().split('\n').pop()}`;
      return;
    }
    target.atlasError = '星图没有更新：这台电脑没有安装 Python。论文可以照常浏览';
  })();
}

// ===== 自动 =====
function schedule(log = () => {}) {
  const tick = async () => {
    try {
      const { found, offline } = await check();
      if (offline) return log('检查新论文：连不上网，明天再试');
      const ready = found.filter(f => f.ready);
      if (ready.length) log(`有新的会议录：${ready.map(f => `${f.conf} ${f.year}`).join('、')}${settings.auto ? '，开始导入' : '，可以在「馆藏」页导入'}`);
      if (settings.auto && ready.length && !busy()) start(ready, { ask: false });
    } catch (e) {
      log(`检查新论文失败：${e.message}`);
    }
  };
  const last = settings.checkedAt ? Date.now() - Date.parse(settings.checkedAt) : Infinity;
  setTimeout(tick, last > DAY / 2 ? 4000 : DAY - last).unref();
  setInterval(tick, DAY).unref();
}

function status() {
  const vols = volumes(), cap = capacity();
  return {
    volumes: vols, capacity: { ...cap, free: Number.isFinite(cap.free) ? cap.free : null },
    settings: { auto: settings.auto, limitMB: settings.limitMB }, found: settings.found, checkedAt: settings.checkedAt, checking: !!checking,
    defaultScope: DEFAULT_SCOPE, engine: zh.engine(), job: jobView(),
  };
}

function setSettings({ auto, limitMB }) {
  const patch = {};
  if (typeof auto === 'boolean') patch.auto = auto;
  if (limitMB !== undefined) {
    const n = Math.round(Number(limitMB));
    if (!(n >= 50 && n <= 1024 * 1024)) throw new Error('上限要在 50 MB 到 1 TB 之间');
    patch.limitMB = n;
  }
  saveSettings(patch);
}

module.exports = { CONFS, DATA, STATE, SOURCES, volumeFile, zhFile, readJson, writeFile, volumes, capacity, planEviction, writeConferences, check, start, confirm, cancel, schedule, status, setSettings, translatePaper, startTranslate };
