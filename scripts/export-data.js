// 把 reports/*.md 里的 ACL 2025 论文导出为静态 JSON（client/public/data/）
// 用法: node scripts/export-data.js
// 其他会议和年份用 node scripts/import.js 导入

const path = require('path');
const fs = require('fs');
const { loadAllPapers } = require('../server/parser');
const { extractNounKeywords } = require('../server/keywords');
const { categorize } = require('../server/classify');
const { DATA: OUT_DIR, volumes, writeConferences } = require('../server/library');

const REPORTS_DIR = path.resolve(__dirname, '..', 'reports');

// 确保输出目录存在
if (!fs.existsSync(OUT_DIR)) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
}

async function main() {
  console.log('=== Paper Insight 数据导出 ===\n');

  // 1. 导出 ACL 论文
  console.log('[1/3] 导出 ACL 2025 论文...');
  const papers = loadAllPapers(REPORTS_DIR, (cur, total, msg) => {
    process.stdout.write(`\r  ${msg}`);
  });
  console.log(`\n  共 ${papers.length} 篇论文`);

  // 官方没有收录摘要的论文，报告里写的是「无」
  for (const p of papers) if (p.abstract_en === '无') p.abstract_en = p.abstract_zh = '';

  // 添加分类
  for (const p of papers) {
    const [cat, sub] = categorize(p.title, p.abstract_en || '');
    p.category = p.category || cat;
    p.subcategory = sub;
  }

  // 保存 ACL 论文
  const papersPath = path.join(OUT_DIR, 'papers.json');
  fs.writeFileSync(papersPath, JSON.stringify(papers));
  console.log(`  已保存: papers.json (${(fs.statSync(papersPath).size / 1024 / 1024).toFixed(2)} MB)\n`);

  // 2. 导出关键词
  console.log('[2/3] 导出关键词...');
  for (const lang of ['en', 'zh']) {
    const kw = extractNounKeywords(papers, lang, 150);
    const kwPath = path.join(OUT_DIR, `keywords-${lang}.json`);
    fs.writeFileSync(kwPath, JSON.stringify(kw));
    console.log(`  已保存: keywords-${lang}.json`);
  }
  console.log();

  // 3. 导出分类统计
  console.log('[3/3] 导出分类统计...');
  const categories = {};
  const subcategories = {};
  const catSubMap = {};
  for (const p of papers) {
    const cat = p.category || '其他';
    const sub = p.subcategory || '其他';
    categories[cat] = (categories[cat] || 0) + 1;
    subcategories[sub] = (subcategories[sub] || 0) + 1;
    if (!catSubMap[cat]) catSubMap[cat] = {};
    catSubMap[cat][sub] = (catSubMap[cat][sub] || 0) + 1;
  }
  const filtersPath = path.join(OUT_DIR, 'filters.json');
  fs.writeFileSync(filtersPath, JSON.stringify({ categories, subcategories, catSubMap, total: papers.length }));
  console.log(`  已保存: filters.json\n`);

  // 4. 会议目录按实际存在的各卷重写；其他会议和年份用 scripts/import.js 导入
  writeConferences({ 'ACL-2025': papers.length });
  console.log('会议目录已更新: conferences.json');
  for (const v of volumes()) console.log(`  ${v.conf} ${v.year}: ${v.count} 篇，${(v.bytes / 1024 / 1024).toFixed(1)} MB`);
}

main().catch(e => {
  console.error('导出失败:', e);
  process.exit(1);
});
