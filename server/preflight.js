// 启动前检查：依赖是否装好、网页是否已构建。只用 Node 内置模块，缺依赖时也能给出提示。

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const BASE = path.resolve(__dirname, '..');
const CLIENT = path.join(BASE, 'client');
const DIST = path.join(CLIENT, 'dist');
const INDEX = path.join(DIST, 'index.html');

// 这些文件变了，网页就需要重新构建。public/data 由服务器直接提供，不在其中
const SOURCES = ['src', 'index.html', 'package.json', 'vite.config.ts'];

function newestMtime(target) {
  const stat = fs.statSync(target, { throwIfNoEntry: false });
  if (!stat) return 0;
  if (!stat.isDirectory()) return stat.mtimeMs;
  return Math.max(0, ...fs.readdirSync(target).map(name => newestMtime(path.join(target, name))));
}

function stop(message) {
  console.error(`\n${message}\n`);
  process.exit(1);
}

module.exports = function preflight() {
  const installed = [path.join(BASE, 'node_modules', 'express'), path.join(CLIENT, 'node_modules', 'vite')];
  const built = fs.statSync(INDEX, { throwIfNoEntry: false });

  if (!fs.existsSync(installed[0]) || (!built && !fs.existsSync(installed[1]))) {
    stop('依赖还没有安装，请先运行：npm run install:all');
  }

  const stale = built && Math.max(...SOURCES.map(s => newestMtime(path.join(CLIENT, s)))) > built.mtimeMs;
  if (built && !stale) return DIST;

  console.log(built ? '网页源码或数据有更新，正在重新构建……' : '第一次启动，正在构建网页……');
  try {
    execSync('npm run build', { cwd: CLIENT, stdio: 'inherit' });
  } catch {
    if (!fs.existsSync(INDEX)) stop('网页构建失败，原因见上方输出。');
    console.warn('\n构建失败，原因见上方输出。先用上一次构建的网页启动，内容可能不是最新的。\n');
  }
  return DIST;
};
