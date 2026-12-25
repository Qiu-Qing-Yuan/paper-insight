// 网页用的轻量数据，由各卷的原始文件现算，不另外存进仓库：
//   list/<卷>.json      题目、作者、类别、方向，不带摘要。论文列表等页面先下载它，大小约为原文件的六分之一
//   text/<卷>/<n>.json  摘要，每 PART 篇一份，看哪篇取哪份：[[编号, 英文, 中文], …]
//   words/<卷>.json     每篇论文出现了哪些术语，词云用
// 本机由 index.js 按需生成；在线版在构建时写进 dist/data/（client/vite.config.ts）。

const fs = require('fs');
const path = require('path');
const { categorize } = require('./classify');
const { wordsOf } = require('./keywords');

const PART = 64;
const KEY = /^([A-Za-z]+)-(\d{4})$/;

const fileOf = (dir, key) => path.join(dir, key === 'ACL-2025' ? 'papers.json' : `external-${key}.json`);
const zhOf = (dir, key) => path.join(dir, 'zh', `${key}.json`);
const stampOf = file => fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs || 0;

/** 取值不多的一列：值表 + 序号 */
function coded(values) {
  const seen = new Map();
  const at = values.map(v => { if (!seen.has(v)) seen.set(v, seen.size); return seen.get(v); });
  return { of: [...seen.keys()], at };
}

function build(dir, key) {
  const papers = JSON.parse(fs.readFileSync(fileOf(dir, key), 'utf8'));
  let zh = {};
  try { zh = JSON.parse(fs.readFileSync(zhOf(dir, key), 'utf8')); } catch { /* 这一卷没有存好的译文 */ }

  const text = papers.map(p => [p.id, p.abstract_en || '', p.abstract_zh || zh[p.id]?.[1] || '']);
  // 分类要看摘要，所以在这里算好。用制表符连接，网页再拆开
  const kind = coded(papers.map(p => categorize(p.title, p.abstract_en || '').join('\t')));
  const column = (name, values) => (values.some(Boolean) ? { [name]: values } : {});
  const list = {
    part: PART,
    id: papers.map(p => p.id),
    title: papers.map(p => p.title),
    ...column('title_zh', papers.map(p => zh[p.id]?.[0] || p.title_zh || '')),
    authors: papers.map(p => (p.authors || []).join('\n')),
    venue: coded(papers.map(p => p.venue || '')),
    kind,
    ...column('pdf_url', papers.map(p => p.pdf_url || '')),
    ...column('page_url', papers.map(p => p.page_url || '')),
    // 每篇一位数字：1 有英文摘要，2 有中文摘要，3 都有
    has: text.map(([, en, cn]) => (en ? 1 : 0) + (cn ? 2 : 0)).join(''),
  };

  const words = {};
  for (const lang of ['en', 'zh']) {
    const all = new Map();
    const rows = papers.map((p, i) => wordsOf({ title: p.title, abstract_en: text[i][1], abstract_zh: text[i][2] }, lang)
      .map(w => { if (!all.has(w)) all.set(w, all.size); return all.get(w); }));
    if (all.size) words[lang] = { of: [...all.keys()], rows };
  }

  const parts = [];
  for (let i = 0; i < text.length; i += PART) parts.push(JSON.stringify(text.slice(i, i + PART)));
  return { list: JSON.stringify(list), words: JSON.stringify(words), parts };
}

const made = new Map();
/** 原始文件或译文变了才重算；只留最近用到的几卷 */
function volume(dir, key) {
  const at = stampOf(fileOf(dir, key));
  if (!at) return null;
  const stamp = `${dir}|${at}|${stampOf(zhOf(dir, key))}`;
  let hit = made.get(key);
  if (hit?.stamp !== stamp) hit = { stamp, ...build(dir, key) };
  made.delete(key);
  made.set(key, hit);
  if (made.size > 4) made.delete(made.keys().next().value);
  return hit;
}

/** 按网址取内容，如 list/ICML-2026.json、text/ICML-2026/12.json；没有就返回 null */
function pick(dir, url) {
  const m = /^\/?(?:(list|words)\/([A-Za-z]+-\d{4})|text\/([A-Za-z]+-\d{4})\/(\d{1,4}))\.json$/.exec(url);
  if (!m) return null;
  const v = volume(dir, m[2] || m[3]);
  return v && ((m[1] ? v[m[1]] : v.parts[Number(m[4])]) || null);
}

/** 全部写成文件，给在线版用 */
function writeAll(dir, out) {
  const keys = fs.readdirSync(dir).map(f => (f === 'papers.json' ? 'ACL-2025' : (/^external-(.+)\.json$/.exec(f) || [])[1])).filter(k => KEY.test(k || ''));
  for (const sub of ['list', 'words', 'text']) fs.mkdirSync(path.join(out, sub), { recursive: true });
  for (const key of keys) {
    const { list, words, parts } = build(dir, key);
    fs.writeFileSync(path.join(out, 'list', `${key}.json`), list);
    fs.writeFileSync(path.join(out, 'words', `${key}.json`), words);
    fs.mkdirSync(path.join(out, 'text', key), { recursive: true });
    parts.forEach((p, i) => fs.writeFileSync(path.join(out, 'text', key, `${i}.json`), p));
  }
  return keys.length;
}

module.exports = { pick, writeAll };
