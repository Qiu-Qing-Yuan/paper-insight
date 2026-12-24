// 论文标题和摘要的中文翻译。
// 引擎按顺序尝试：在 .env 里配置的大模型接口 → Google 翻译的公开接口。都不通时由网页改用浏览器自带的翻译。
// 译文经过术语表修正（client/src/glossary.json，与网页共用），存进 client/public/data/zh/<会议>-<年份>.json。

const path = require('path');
const { get, wait } = require('./net');
const RULES = require('../client/src/glossary.json').map(r => ({ en: new RegExp(r.en, 'i'), not: r.not && new RegExp(r.not, 'i'), zh: new RegExp(r.zh, 'g'), to: r.to }));

try { process.loadEnvFile(path.resolve(__dirname, '..', '.env')); } catch { /* 没有 .env 就只用公开接口 */ }

/** 按原文修正译文里的术语：原文说的是 transformer，译文里的「变压器」才改 */
function polish(en, zh) {
  let out = zh || '';
  for (const r of RULES) if (r.en.test(en) && !r.not?.test(en)) out = out.replace(r.zh, r.to);
  // 中文与新换上的英文词之间留空格，与其余译文一致
  return out.replace(/([\u4e00-\u9fff])(Transformer|Dropout)/g, '$1 $2').replace(/(Transformer|Dropout)([\u4e00-\u9fff])/g, '$1 $2').trim();
}

const hasChinese = s => /[\u4e00-\u9fff]/.test(s || '');

// ===== 引擎：一组英文 → 同样多的中文 =====
const llm = {
  name: process.env.TRANSLATE_MODEL,
  ready: () => !!(process.env.TRANSLATE_API_URL && process.env.TRANSLATE_API_KEY && process.env.TRANSLATE_MODEL),
  batch: 20, gap: 100,
  async run(texts, signal) {
    const url = process.env.TRANSLATE_API_URL.replace(/\/+$/, '').replace(/(\/chat\/completions)?$/, '/chat/completions');
    const system = '你是计算机科学论文的译者。用户给出一个 JSON 字符串数组，每一项是论文的标题或摘要。逐项译成准确、通顺的简体中文，保留模型名、数据集名、缩写和公式；agent 译作智能体，token 译作词元，Transformer 不译。只输出 JSON：{"zh": ["…"]}，项数与输入相同。';
    const res = await get(url, {
      method: 'POST', timeout: 180000, tries: 2, signal,
      headers: { Authorization: `Bearer ${process.env.TRANSLATE_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: process.env.TRANSLATE_MODEL, temperature: 0.2, messages: [{ role: 'system', content: system }, { role: 'user', content: JSON.stringify(texts) }] }),
    });
    // 密钥不对要让用户知道，不能悄悄换成别的引擎
    if (res.status === 401 || res.status === 403) throw Object.assign(new Error('翻译接口拒绝了密钥，请检查 .env'), { fatal: true });
    if (res.status !== 200) throw new Error(`翻译接口返回 ${res.status}`);
    const said = JSON.parse(res.text).choices?.[0]?.message?.content || '';
    const { zh } = JSON.parse(said.slice(said.indexOf('{'), said.lastIndexOf('}') + 1));
    if (!Array.isArray(zh) || zh.length !== texts.length) throw new Error('翻译接口返回的条数对不上');
    return zh.map(String);
  },
};

let restUntil = 0;
const google = {
  name: 'Google 翻译',
  ready: () => Date.now() > restUntil,
  batch: 12, gap: 1500, // 公开接口请求得慢一些
  async run(texts, signal) {
    // 换行原样保留，用它分开各条。网址不能太长，每次最多约 4000 字符
    const out = [];
    const line = texts.map(t => t.replace(/\s+/g, ' ').trim());
    for (let i = 0; i < line.length;) {
      let n = 1, size = line[i].length;
      while (i + n < line.length && size + line[i + n].length < 4000) size += line[i + n++].length;
      const q = line.slice(i, i + n).join('\n').slice(0, 6000);
      let res;
      try {
        res = await get(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t&q=${encodeURIComponent(q)}`, { timeout: 15000, tries: 1, signal });
      } catch (e) {
        // 被限流后歇十分钟，不反复去敲；连不上就歇一分钟，免得每篇都等到超时
        if (signal?.aborted) throw e;
        restUntil = Date.now() + (e.status === 429 ? 10 : 1) * 60000;
        throw new Error(e.status === 429 ? 'Google 翻译暂时限流' : '连不上 Google 翻译');
      }
      if (res.status !== 200) throw new Error(`Google 翻译返回 ${res.status}`);
      const zh = JSON.parse(res.text)[0].map(p => p[0] || '').join('').split('\n');
      if (zh.length !== n) throw new Error('Google 翻译返回的条数对不上');
      out.push(...zh);
      i += n;
      if (i < line.length) await wait(1200);
    }
    return out;
  },
};

const ENGINES = [llm, google];
const engine = () => ENGINES.find(e => e.ready())?.name || null;

async function translate(texts, { signal } = {}) {
  let last = new Error('翻译服务暂时用不了');
  for (const e of ENGINES) {
    if (!e.ready()) continue;
    try {
      const zh = await e.run(texts, signal);
      if (!zh.some(hasChinese)) throw new Error('没有得到中文译文');
      return { zh: zh.map((z, i) => polish(texts[i], z)), by: e.name };
    } catch (err) {
      if (signal?.aborted) throw new Error('已取消');
      if (err.fatal) throw err;
      last = err;
    }
  }
  throw last;
}

module.exports = { translate, polish, hasChinese, engine, batchSize: () => ENGINES.find(e => e.ready())?.batch || 1, gap: () => ENGINES.find(e => e.ready())?.gap || 0 };
