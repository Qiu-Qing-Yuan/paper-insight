// 导入会议论文（与网页「馆藏」页用的是同一套代码）
//   node scripts/import.js                      查看有哪些新会议录
//   node scripts/import.js --auto               导入全部新会议录，空间不够时自动移除最老的一年
//   node scripts/import.js ICML 2026            导入一卷；加 --all 连同 Findings、演示、工业等栏目
//   node scripts/import.js NeurIPS 2026 --file papers.bib   从文件导入（.bib / .json / Anthology .xml）
//   其他选项：--limit 800（存储上限，MB）  --no-atlas（不重画星图）

const fs = require('fs');
const lib = require('../server/library');

const args = process.argv.slice(2);
const flag = name => args.includes(name);
const value = name => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);

async function main() {
  if (value('--limit')) lib.setSettings({ limitMB: value('--limit') });
  let items;
  const conf = lib.CONFS.find(c => c.toLowerCase() === (args[0] || '').toLowerCase());
  if (conf) {
    const year = Number(args[1]);
    if (!(year > 1980 && year <= new Date().getFullYear() + 1)) throw new Error('请写明年份，例如：node scripts/import.js ICML 2026');
    items = [{ conf, year, scope: flag('--all') ? 'all' : undefined, text: value('--file') && fs.readFileSync(value('--file'), 'utf8') }];
  } else {
    console.log('正在查看各会议的官方会议录……');
    const { found, offline } = await lib.check();
    if (offline) throw new Error('连不上网，没有查到结果');
    for (const f of found) console.log(`  ${f.conf} ${f.year}  ${f.ready ? '可以导入' : f.error ? `没查到（${f.error}）` : '还没有上线'}${f.count ? `，${f.count} 篇` : ''}  ${f.site}`);
    if (!found.length) console.log('  已经是最新');
    items = found.filter(f => f.ready);
    if (!flag('--auto') || !items.length) return;
  }
  const { job, done } = lib.start(items, { ask: false, atlas: !flag('--no-atlas') });
  let last = '';
  const show = setInterval(() => {
    const r = job.items[job.at], line = `${r.conf} ${r.year} ${job.message}${job.total ? ` ${job.current}/${job.total}` : ''}`;
    if (line === last) return;
    last = line;
    if (process.stdout.isTTY) process.stdout.write(`\r${line.padEnd(70)}`);
  }, 500);
  await done;
  clearInterval(show);
  if (process.stdout.isTTY) process.stdout.write('\n');
  for (const r of job.items) console.log(`${r.conf} ${r.year}  ${r.state === 'done' ? `已导入 ${r.count} 篇` : r.error || '没有完成'}`);
  if (job.evicted) console.log(`空间不够，已移除 ${job.evicted.join('、')} 年的论文`);
  if (job.atlasError) console.log(job.atlasError);
  if (job.state !== 'done') throw new Error(job.message);
}

main().catch(e => { console.error(e.message); process.exitCode = 1; });
