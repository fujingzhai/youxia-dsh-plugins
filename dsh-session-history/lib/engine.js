// 检索程序随数据目录存一份（.engine/<版本>-<指纹>/）：DSH 只负责安装、更新和面板，
// 卸载插件或整个 DSH 之后，各 agent 的检索入口照常可用（要有 Node 22.15+）。
// 目录以点开头：有的 agent 扫技能目录时会把里面的文件夹都算进去。
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { layout } from './config.js';

export const PACKAGE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const ENGINE = join(PACKAGE, 'bin', 'session-history.js');
export const VERSION = JSON.parse(readFileSync(join(PACKAGE, 'package.json'), 'utf8')).version;
const ENTRY = ['bin', 'session-history.js'];
const OPENCC = ['package.json', 'LICENSE', 'THIRD_PARTY_LICENSES.md', 'dist/esm-lib']; // 只用到 esm-lib 这一份

const real = path => { try { return realpathSync(path); } catch { return resolve(path); } };
const inside = (root, path) => { const r = relative(real(root), real(path)); return !!r && r.split(sep)[0] !== '..' && !isAbsolute(r); };

/** 1.10.0 比 1.9.0 新；预发布标记（-rc.1）比正式版旧。 */
export function newer(a, b) {
  const parse = v => { const [core, pre = ''] = String(v || '0').split('-', 2); return [...core.split('.').map(n => Number(n) || 0), pre]; };
  const x = parse(a), y = parse(b);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return x[3] !== y[3] && (!x[3] || (!!y[3] && x[3].localeCompare(y[3], 'en', { numeric: true }) > 0));
}

function sources(root) {
  const out = ['package.json'];
  const walk = dir => { for (const e of readdirSync(join(root, dir), { withFileTypes: true })) {
    if (e.isDirectory()) walk(`${dir}/${e.name}`); else if (e.name.endsWith('.js')) out.push(`${dir}/${e.name}`);
  } };
  walk('bin'); walk('lib');
  return out.sort();
}

const NAMED = /^(\d+\.\d+\.\d+.*)-[0-9a-f]{8}$/;
/** 数据目录里存着的各份引擎，新的在前。只认自己起的目录名，别的东西不碰。 */
function installed(home) {
  const root = layout(home).engine;
  let names = [];
  try { names = readdirSync(root); } catch { /* 还没存过 */ }
  return names.map(name => ({ name, version: NAMED.exec(name)?.[1], engine: join(root, name, ...ENTRY) })).filter(e => e.version && existsSync(e.engine))
    .sort((a, b) => (newer(a.version, b.version) ? -1 : newer(b.version, a.version) ? 1 : 0));
}

/** 已存的、比本包更新的那一份；没有返回 null。两个宿主各装了不同版本时，旧的不覆盖新的。 */
export function newerInstalled(home) {
  const top = installed(home)[0];
  return top && newer(top.version, VERSION) ? top : null;
}

/** 把本包存进数据目录，返回入口路径；已经是这一份就不动。自己就在数据目录里运行时（插件已卸载）原地使用。 */
export function installEngine(home) {
  const root = layout(home).engine;
  if (inside(root, PACKAGE)) return ENGINE;
  const files = sources(PACKAGE), hash = createHash('sha256');
  for (const f of files) hash.update(f + '\0').update(readFileSync(join(PACKAGE, f)));
  const name = `${VERSION}-${hash.digest('hex').slice(0, 8)}`, target = join(root, name);
  if (!existsSync(join(target, ...ENTRY))) {
    const temp = join(root, `tmp-${process.pid}`);
    mkdirSync(temp, { recursive: true });
    try {
      for (const f of files) cpSync(join(PACKAGE, f), join(temp, f));
      // esm-lib/core.js 上两级是包目录；pnpm 装的依赖不在本包的 node_modules 里，要按解析结果找。
      const opencc = resolve(dirname(createRequire(join(PACKAGE, 'package.json')).resolve('opencc-js/core')), '..', '..');
      for (const f of OPENCC) if (existsSync(join(opencc, f))) cpSync(join(opencc, f), join(temp, 'node_modules', 'opencc-js', f), { recursive: true, dereference: true });
      try { renameSync(temp, target); } catch (error) { if (!existsSync(join(target, ...ENTRY))) throw error; } // 别的进程刚装好
    } finally { rmSync(temp, { recursive: true, force: true }); }
  }
  // 旧版本留一份：正在跑的旧进程可能还没读完自己的文件。
  for (const old of installed(home).filter(e => e.name !== name).slice(1)) {
    try { rmSync(join(root, old.name), { recursive: true, force: true }); } catch { /* Windows 上正被占用：下次再清 */ }
  }
  return join(target, ...ENTRY);
}

/** 引擎在数据目录里时，相对数据目录的写法（用 /）；不在里面返回 null。 */
export function withinHome(home, engine) {
  return inside(home, engine) ? relative(real(home), real(engine)).split(sep).join('/') : null;
}

/** 定时整理该用哪一份：数据目录里有更新的就用它，否则用本包自己的。 */
export const engineFor = home => newerInstalled(home)?.engine || ENGINE;
