// 管理后台：登录、访客统计、留言、内容。本机的 Express 和在线函数（api/desk/[do].js）共用这一份。
//
// 访客统计不用 Cookie，也不保存 IP：访客编号是「当天的随机盐 + IP + 浏览器标识」的摘要，
// 盐隔天作废，所以同一个人第二天就是新的编号，也没有办法从编号倒推出 IP。

const crypto = require('crypto');
const store = require('./store');
const { place } = require('./places');

const CONFS = ['ACL', 'EMNLP', 'NeurIPS', 'ICML', 'ICLR'];
const DAY = 86400;
/** 日期一律按北京时间划分，在线函数跑在哪个时区都一样 */
const dayOf = t => new Date(t + 8 * 3600e3).toISOString().slice(0, 10);
const now = () => Date.now();
const id = (n = 9) => crypto.randomBytes(n).toString('base64url');
const hash = (...parts) => crypto.createHash('sha256').update(parts.join('\n')).digest('base64url');

class Refuse extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const text = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max) : '');
const one = (v, list, other = '') => (list.includes(v) ? v : other);
const PAPER = /^(ACL|EMNLP|NeurIPS|ICML|ICLR)-(\d{4})\/([\w.\-~:%]{1,80})$/;
const paperKey = v => (typeof v === 'string' && PAPER.test(v) ? v : '');
const link = v => { const s = text(v, 300); return /^(https?:\/\/|#\/|\/)/.test(s) ? s : ''; };
const json = (s, fallback) => { try { return JSON.parse(s) ?? fallback; } catch { return fallback; } };

/** 同一来源在一段时间里最多做几次 */
async function limit(ctx, what, most, seconds) {
  const n = await store.incr(`rate:${what}:${hash(await daySalt(), ctx.ip).slice(0, 16)}`, seconds);
  if (n > most) throw new Refuse(429, '太频繁了，过一会儿再试');
}

// ===== 账号 =====
const scrypt = (pass, salt) => new Promise((ok, no) => crypto.scrypt(pass, salt, 32, (e, k) => (e ? no(e) : ok(k))));
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(a, b);
const ENV = process.env.ADMIN_PASSWORD ? { user: process.env.ADMIN_USER || 'admin', pass: process.env.ADMIN_PASSWORD } : null;
const WEEK = 7 * DAY;

const account = async () => json(await store.get('account'), null);
async function saveAccount(user, pass) {
  const salt = id(16);
  await store.set('account', JSON.stringify({ user, salt, hash: (await scrypt(pass, salt)).toString('base64url') }));
  await store.set('secret', id(32)); // 换掉签名密钥，以前的登录全部失效
}
const checkUser = v => { const s = text(v, 40); if (!s) throw new Refuse(400, '请填写账号'); return s; };
const checkPass = v => { if (typeof v !== 'string' || v.length < 8) throw new Refuse(400, '密码至少 8 位'); if (v.length > 200) throw new Refuse(400, '密码太长'); return v; };

async function secret() {
  const have = await store.get('secret');
  if (have) return have;
  await store.set('secret', id(32), { nx: true });
  return store.get('secret');
}
/** 环境变量里的密码换了，旧的登录也要失效 */
const sign = async body => crypto.createHmac('sha256', (await secret()) + (ENV ? hash(ENV.user, ENV.pass) : '')).update(body).digest('base64url');
async function session(user, ctx) {
  const body = Buffer.from(JSON.stringify({ user, until: now() + WEEK * 1000, n: id(6) })).toString('base64url');
  return cookie(`${body}.${await sign(body)}`, WEEK, ctx);
}
const cookie = (value, age, ctx) => `pi_desk=${value}; Path=/api/desk; HttpOnly; SameSite=Strict; Max-Age=${age}${ctx.https ? '; Secure' : ''}`;
async function whoami(ctx) {
  const [body, mac] = (/(?:^|;\s*)pi_desk=([^;]+)/.exec(ctx.headers.cookie || '')?.[1] || '').split('.');
  if (!body || !mac || !same(Buffer.from(mac), Buffer.from(await sign(body)))) return null;
  const s = json(Buffer.from(body, 'base64url').toString(), {});
  return s.until > now() ? s.user : null;
}

// ===== 访客 =====
const MAX_LINES = 60000; // 一天最多记这么多条，防止被人灌满
const BOT = /bot|crawl|spider|slurp|headless|lighthouse|preview|monitor|curl|wget|python|axios|node-fetch/i;
const PAGES = ['/', '/atlas', '/trends', '/library', '/overview', '/papers', '/paper', '/wordcloud', '/charts', '/tools', '/favorites', '/history', '/user', '/board'];

let salt = { day: '', value: '' };
async function daySalt() {
  const day = dayOf(now());
  if (salt.day !== day) {
    await store.set(`salt-${day}`, id(24), { ttl: 2 * DAY, nx: true });
    salt = { day, value: await store.get(`salt-${day}`) };
  }
  return salt.value;
}
const visitorId = async ctx => hash(await daySalt(), ctx.ip, ctx.headers['user-agent'] || '').slice(0, 12);

const device = ua => (/ipad|tablet|(android(?!.*mobile))/i.test(ua) ? '平板' : /mobi|iphone|android/i.test(ua) ? '手机' : '电脑');
const system = ua => (/windows/i.test(ua) ? 'Windows' : /iphone|ipad|ios/i.test(ua) ? 'iOS' : /mac os/i.test(ua) ? 'macOS' : /harmony/i.test(ua) ? 'HarmonyOS' : /android/i.test(ua) ? 'Android' : /linux/i.test(ua) ? 'Linux' : '其他');
const browser = ua => (/micromessenger/i.test(ua) ? '微信' : /edg/i.test(ua) ? 'Edge' : /opr\//i.test(ua) ? 'Opera' : /firefox|fxios/i.test(ua) ? 'Firefox' : /qqbrowser/i.test(ua) ? 'QQ 浏览器' : /chrome|crios/i.test(ua) ? 'Chrome' : /safari/i.test(ua) ? 'Safari' : '其他');

const SOURCES = [
  [/(^|\.)google\./, 'Google'], [/(^|\.)bing\.com$/, '必应'], [/(^|\.)baidu\.com$/, '百度'], [/(^|\.)(sogou|so)\.com$/, '搜狗与 360'], [/duckduckgo\.com$/, 'DuckDuckGo'], [/yandex\./, 'Yandex'],
  [/(^|\.)github\.(com|io)$/, 'GitHub'], [/zhihu\.com$/, '知乎'], [/(^|\.)(weixin|wx)\.qq\.com$/, '微信'], [/(^|\.)qq\.com$/, 'QQ'], [/bilibili\.com$|^b23\.tv$/, 'B 站'], [/xiaohongshu\.com$|^xhslink\.com$/, '小红书'], [/weibo\.(com|cn)$/, '微博'], [/csdn\.net$/, 'CSDN'], [/juejin\.cn$/, '掘金'], [/douban\.com$/, '豆瓣'],
  [/^(t\.co|(.*\.)?(x|twitter)\.com)$/, 'X'], [/reddit\.com$/, 'Reddit'], [/news\.ycombinator\.com$/, 'Hacker News'], [/linkedin\.com$|^lnkd\.in$/, 'LinkedIn'], [/facebook\.com$/, 'Facebook'], [/youtube\.com$/, 'YouTube'], [/^t\.me$|telegram\.org$/, 'Telegram'], [/discord\.com$/, 'Discord'],
  [/(chatgpt|openai)\.com$/, 'ChatGPT'], [/claude\.ai$/, 'Claude'], [/perplexity\.ai$/, 'Perplexity'], [/kimi\.(com|ai)$|moonshot\.cn$/, 'Kimi'], [/doubao\.com$/, '豆包'], [/deepseek\.com$/, 'DeepSeek'], [/arxiv\.org$/, 'arXiv'], [/huggingface\.co$/, 'Hugging Face'], [/vercel\.(com|app)$/, 'Vercel'],
];
/** 来源：先看链接上的 utm_source，再看来路网站 */
function sourceOf(ref, utm, ctx) {
  const tag = text(utm, 40).toLowerCase();
  if (tag) return { name: SOURCES.find(([re]) => re.test(`${tag}.com`))?.[1] || tag, host: '' };
  let host = '';
  try { host = new URL(ref).hostname.replace(/^www\./, '').slice(0, 80); } catch { /* 没有来路 */ }
  if (host && host === (ctx.headers.host || '').replace(/:\d+$/, '').replace(/^www\./, '')) host = '';
  if (host) return { name: SOURCES.find(([re]) => re.test(host))?.[1] || host, host };
  return { name: /micromessenger/i.test(ctx.headers['user-agent'] || '') ? '微信' : '直接打开', host: '' };
}

/** 网页发来的一批事件：第一条是进站，其余是换页面和心跳 */
async function hit(ctx) {
  if (ctx.local && store.kind === 'redis') return { ok: true }; // 在本机调试时，不混进线上的访客
  const { body } = ctx, ua = ctx.headers['user-agent'] || '';
  if (!ua || BOT.test(ua) || ctx.headers.dnt === '1' || ctx.headers['sec-gpc'] === '1') return { ok: true };
  const sid = typeof body?.s === 'string' && /^[\w-]{8,24}$/.test(body.s) ? body.s : '';
  const events = Array.isArray(body?.e) ? body.e.slice(0, 20) : [];
  if (!sid || !events.length) throw new Refuse(400, '缺少内容');
  await limit(ctx, 'hit', 240, 60);
  const t = now(), key = `log-${dayOf(t)}`, keep = (await settings()).keepDays;
  for (const e of events) {
    const line = { s: sid, t };
    const page = one(e?.page, PAGES);
    if (e?.k === 'v') {
      const src = sourceOf(e.ref, e.utm, ctx);
      Object.assign(line, { k: 'v', u: await visitorId(ctx), src: src.name, host: src.host || undefined, dev: device(ua), os: system(ua), br: browser(ua), old: e.old ? 1 : undefined, ...place(ctx, text(e.tz, 40)) });
    } else if (e?.k !== 'p' && e?.k !== 'e') continue;
    else line.k = e.k;
    if (e.k !== 'e') {
      if (!page) continue;
      line.p = page;
      if (paperKey(e.paper)) line.paper = e.paper;
      if (text(e.q, 40)) line.q = text(e.q, 40).toLowerCase();
    }
    if (await store.push(key, JSON.stringify(line), (keep + 2) * DAY) > MAX_LINES) break;
  }
  return { ok: true };
}

/** 把逐条事件合成一次次访问 */
function fold(lines) {
  const all = new Map();
  for (const raw of lines) {
    const e = json(raw, null);
    if (!e) continue;
    let v = all.get(e.s);
    if (!v) {
      if (e.k !== 'v') continue; // 进站记录在更早的日子里，不在这次查询的范围内
      all.set(e.s, v = { s: e.s, t: e.t, end: e.t, u: e.u, src: e.src, host: e.host, cc: e.cc || '', area: e.area, at: e.at, guess: e.guess, dev: e.dev || '其他', os: e.os || '其他', br: e.br || '其他', old: e.old, trail: [] });
    }
    v.end = Math.max(v.end, e.t);
    const last = v.trail[v.trail.length - 1];
    if (e.p && !(last && last.p === e.p && last.paper === e.paper && last.q === e.q) && v.trail.length < 60) v.trail.push({ t: e.t, p: e.p, paper: e.paper, q: e.q });
  }
  return [...all.values()];
}
async function visits(ctx) {
  const days = Math.max(1, Math.min(400, Number(ctx.query.days) || 1)), today = now();
  const keys = Array.from({ length: days }, (_, i) => `log-${dayOf(today - (days - 1 - i) * DAY * 1000)}`);
  const lines = [];
  for (let i = 0; i < keys.length; i += 10) for (const day of await store.lists(keys.slice(i, i + 10))) for (const l of day) lines.push(l);
  const out = fold(lines);
  // 太多时只给最近的，总数另外说明
  const most = 20000;
  return { now: today, from: Date.parse(`${dayOf(today - (days - 1) * DAY * 1000)}T00:00:00+08:00`), total: out.length, visits: out.slice(-most) };
}
/** 正在进行的访问；网页每隔几秒来问一次 */
async function live() {
  const t = now(), [today, before] = await store.lists([`log-${dayOf(t)}`, ...(dayOf(t) === dayOf(t - 6e5) ? [] : [`log-${dayOf(t - 6e5)}`])]);
  const list = fold([...(before || []), ...today]);
  return { now: t, visits: list.filter(v => v.end > t - 6e5), unread: await unread() };
}

// ===== 设置 =====
const SETTINGS = { keepDays: 180, board: true };
let conf = { at: 0, value: SETTINGS };
async function settings(fresh) {
  if (fresh || now() - conf.at > 60000) conf = { at: now(), value: { ...SETTINGS, ...json(await store.get('settings'), {}) } };
  return conf.value;
}
async function saveSettings({ body }) {
  const s = { ...(await settings(true)) };
  if ('keepDays' in body) { const n = Number(body.keepDays); if (![30, 90, 180, 365].includes(n)) throw new Refuse(400, '保留时间不对'); s.keepDays = n; }
  if ('board' in body) s.board = body.board === true;
  await store.set('settings', JSON.stringify(s));
  conf = { at: now(), value: s };
  return s;
}

// ===== 留言 =====
const KINDS = ['建议', '问题', '想法'];
async function say(ctx) {
  const { body = {} } = ctx;
  if (body.site) return { ok: true }; // 这个输入框人看不见，填了的是程序
  const words = text(body.text, 2000);
  if (words.length < 2) throw new Refuse(400, '写几个字再发吧');
  if ((words.match(/https?:\/\//g) || []).length > 5) throw new Refuse(400, '链接太多了');
  if (!(await settings()).board) throw new Refuse(403, '站长暂时关闭了留言');
  await limit(ctx, 'say', 5, 600);
  if (await store.incr('rate:say:all', DAY) > 500) throw new Refuse(429, '今天的留言已经满了，明天再来');
  const m = {
    id: `${now().toString(36)}${id(4)}`, t: now(), kind: one(body.kind, KINDS, '想法'), text: words,
    name: text(body.name, 30), contact: text(body.contact, 100), at: one(body.page, PAGES), paper: paperKey(body.paper), open: body.open !== false,
    cc: place(ctx, text(body.tz, 40)).cc, dev: device(ctx.headers['user-agent'] || ''),
  };
  await store.hset('messages', m.id, JSON.stringify(m));
  return { ok: true };
}
const messages = async () => Object.values(await store.hall('messages')).map(s => json(s, null)).filter(Boolean).sort((a, b) => b.t - a.t);
const unread = async () => (await messages()).filter(m => !m.read && !m.gone).length;
/** 留言板只给公开的内容，联系方式不会出现在这里 */
async function board() {
  const s = await settings();
  const list = (await messages()).filter(m => m.shown && !m.gone).slice(0, 200);
  return { open: s.board, messages: list.map(({ id, t, kind, text, name, at, paper, reply, replied }) => ({ id, t, kind, text, name, at, paper, reply, replied })) };
}
async function mark({ body = {} }) {
  const m = json((await store.hall('messages'))[text(body.id, 40)], null);
  if (!m) throw new Refuse(404, '这条留言已经不在了');
  for (const k of ['read', 'shown', 'gone', 'star']) if (k in body) m[k] = body[k] === true;
  if (m.shown && !m.open) throw new Refuse(400, '留言的人没有同意公开');
  if ('reply' in body) { m.reply = text(body.reply, 2000); m.replied = m.reply ? now() : undefined; m.read = true; }
  await store.hset('messages', m.id, JSON.stringify(m));
  return m;
}
async function drop({ body = {} }) {
  await store.hdel('messages', text(body.id, 40));
  return { ok: true };
}

// ===== 内容：公告、推荐、论文修正、日程 =====
const EMPTY = { notice: null, picks: [], fixes: {}, schedules: {} };
const site = async () => ({ ...EMPTY, ...json(await store.get('site'), {}) });
const date = v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : '');
/** 每次只存改动的那一部分，两个窗口同时开着也不会互相盖掉 */
async function saveSite({ body = {} }) {
  const s = await site();
  if ('notice' in body) {
    const n = body.notice, words = text(n?.text, 200);
    s.notice = words ? { id: id(5), text: words, link: link(n.link), until: date(n.until), on: n.on !== false } : null;
  }
  if ('picks' in body) {
    s.picks = (Array.isArray(body.picks) ? body.picks : []).slice(0, 24).map(p => ({ key: paperKey(p?.key), title: text(p?.title, 400), note: text(p?.note, 200) })).filter(p => p.key && p.title);
  }
  if ('fix' in body) {
    const key = paperKey(body.fix?.key), f = body.fix || {};
    if (!key) throw new Refuse(400, '没有指定论文');
    const next = {};
    for (const [k, max] of [['title', 400], ['title_zh', 400], ['abstract_zh', 6000], ['category', 30], ['subcategory', 40]]) if (text(f[k], max)) next[k] = text(f[k], max);
    if (f.hidden === true) next.hidden = true;
    if (Object.keys(next).length) s.fixes[key] = { ...next, was: text(f.was, 400), t: now() };
    else delete s.fixes[key];
    if (Object.keys(s.fixes).length > 3000) throw new Refuse(400, '修正太多了，请改数据文件');
  }
  if ('schedule' in body) {
    const { key, entry } = body.schedule || {}, m = /^(\w+)-(\d{4})$/.exec(key || '');
    if (!m || !CONFS.includes(m[1])) throw new Refuse(400, '没有这个会议');
    if (!entry) delete s.schedules[key];
    else {
      const dates = (Array.isArray(entry.dates) ? entry.dates : []).slice(0, 16).map(d => ({ label: text(d?.label, 30), date: date(d?.date), ...(d?.aoe ? { aoe: true } : {}) }));
      if (dates.some(d => !d.label || !d.date)) throw new Refuse(400, '每个节点都要有名称和日期');
      s.schedules[key] = { dates: dates.sort((a, b) => a.date.localeCompare(b.date)), location: text(entry.location, 80), website: link(entry.website), t: now() };
    }
  }
  await store.set('site', JSON.stringify(s));
  return s;
}

// ===== 分派 =====
const open = {
  'POST hit': hit,
  'POST say': say,
  'GET board': board,
  'GET site': async () => { const { fixes, ...s } = await site(); return { ...s, fixes: Object.fromEntries(Object.entries(fixes).map(([k, { was, t, ...f }]) => [k, f])) }; },
  'GET me': async ctx => ({ user: await whoami(ctx), ready: !!(ENV || await account()), local: ctx.local, fixed: !!ENV, storage: store.kind }),
  async 'POST setup'(ctx) {
    if (!ctx.local) throw new Refuse(403, '第一次设置账号，要在运行服务的这台电脑上操作');
    if (ENV || await account()) throw new Refuse(409, '已经有账号了，请直接登录');
    const user = checkUser(ctx.body?.user);
    await saveAccount(user, checkPass(ctx.body?.pass));
    ctx.cookie = await session(user, ctx);
    return { user };
  },
  async 'POST login'(ctx) {
    await limit(ctx, 'login', 8, 600);
    const { user, pass } = ctx.body || {}, acc = await account();
    if (!ENV && !acc) throw new Refuse(409, '还没有设置账号');
    const salt = acc?.salt || 'x', given = await scrypt(String(pass || '').slice(0, 200), salt);
    const want = ENV ? await scrypt(ENV.pass, salt) : Buffer.from(acc.hash, 'base64url');
    // 账号错还是密码错，不告诉对方
    if (!same(given, want) || text(user, 40) !== (ENV || acc).user) throw new Refuse(401, '账号或密码不对');
    ctx.cookie = await session((ENV || acc).user, ctx);
    return { user: (ENV || acc).user };
  },
  async 'POST logout'(ctx) { ctx.cookie = cookie('', 0, ctx); return { ok: true }; },
};
const guarded = {
  'GET visits': visits,
  'GET live': live,
  'GET inbox': async () => ({ messages: await messages() }),
  'POST mark': mark,
  'POST drop': drop,
  'GET content': site,
  'POST content': saveSite,
  'GET settings': () => settings(true),
  'POST settings': saveSettings,
  async 'POST password'(ctx) {
    if (ENV) throw new Refuse(400, '账号由环境变量 ADMIN_USER 和 ADMIN_PASSWORD 设定，请到那里修改');
    await limit(ctx, 'login', 8, 600);
    const acc = await account(), { old, user, pass } = ctx.body || {};
    if (!same(await scrypt(String(old || '').slice(0, 200), acc.salt), Buffer.from(acc.hash, 'base64url'))) throw new Refuse(401, '现在的密码不对');
    const name = checkUser(user);
    await saveAccount(name, checkPass(pass));
    ctx.cookie = await session(name, ctx);
    return { user: name };
  },
  /** 清除某一天及以前的访客记录 */
  async 'POST forget'({ body = {} }) {
    const last = date(body.before);
    if (!last) throw new Refuse(400, '日期不对');
    const t = now();
    for (let i = 0; i < 400; i++) { const d = dayOf(t - i * DAY * 1000); if (d <= last) await store.del(`log-${d}`); }
    return { ok: true };
  },
};

/** ctx: { method, do, query, body, headers, ip, local, https } → { status, data, cache, cookie } */
async function handle(ctx) {
  ctx.body = ctx.body && typeof ctx.body === 'object' ? ctx.body : {};
  const name = `${ctx.method} ${ctx.do}`, fn = open[name] || guarded[name];
  try {
    if (!fn) throw new Refuse(404, 'Not found');
    if (!store) throw new Refuse(503, '这个网站还没有接入存储');
    if (ctx.method !== 'GET') {
      // 登录凭证是 SameSite=Strict，这里再确认请求来自本站页面
      const from = ctx.headers.origin;
      if (from && new URL(from).host !== ctx.headers.host) throw new Refuse(403, '只能在本站使用');
      if (!/^application\/json/.test(ctx.headers['content-type'] || '')) throw new Refuse(415, '内容类型不对');
    }
    if (guarded[name] && !await whoami(ctx)) throw new Refuse(401, '请先登录');
    const data = await fn(ctx);
    return { status: 200, data, cookie: ctx.cookie, cache: name === 'GET site' || name === 'GET board' ? 'public, max-age=0, s-maxage=20, stale-while-revalidate=60' : 'no-store' };
  } catch (e) {
    if (!(e instanceof Refuse)) console.error('[后台]', name, e.message);
    return { status: e.status || 500, data: { error: e instanceof Refuse ? e.message : '服务器出了点问题' }, cache: 'no-store' };
  }
}

/** 清掉过期的访客记录（在线版由 Redis 的有效期自动清） */
async function sweep() {
  if (store?.kind !== 'file') return;
  const { keepDays } = await settings(true), t = now();
  for (let i = keepDays; i < keepDays + 400; i++) await store.del(`log-${dayOf(t - i * DAY * 1000)}`);
}

module.exports = { handle, sweep };
