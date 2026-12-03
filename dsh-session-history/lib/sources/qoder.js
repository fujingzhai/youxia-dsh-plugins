// Qoder（CLI 国际版 ~/.qoder 与国内版 ~/.qoder-cn）：<配置根>/projects/<项目>/<会话>.jsonl，
// 行格式与 Claude Code 一致（user／assistant／custom-title／ai-title）。
// 技能默认只读各自配置根下的 skills（~/.agents/skills 须在设置里显式启用，不列入默认检测）。
import { basename, join } from 'node:path';
import { realpathSync } from 'node:fs';
import { home, expand, filesTwoDeep, isDir } from '../files.js';
import { sortPaths } from '../py.js';
import claude from './claude.js';

const real = path => { try { return realpathSync(path); } catch { return path; } };

function uniqueDirs(list) {
  const out = [], seen = new Set();
  for (const dir of list) {
    if (!dir) continue;
    const key = real(dir);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(dir);
  }
  return out;
}

export function locate(env = process.env) {
  const intlEnv = env.QODER_CONFIG_DIR?.trim();
  const cnEnv = env.QODERCN_CONFIG_DIR?.trim();
  const intlBase = intlEnv ? expand(intlEnv) : join(home(), '.qoder');
  const cnBase = cnEnv ? expand(cnEnv) : join(home(), '.qoder-cn');
  const bases = uniqueDirs([intlBase, cnBase]);
  const active = bases.filter(isDir);
  const shown = active.length ? active : bases;
  return {
    base: intlBase,
    projects: join(intlBase, 'projects'),
    roots: bases.map(b => join(b, 'projects')),
    marks: bases,
    skills: shown.map(b => join(b, 'skills')),
  };
}

export function files(paths) {
  const roots = uniqueDirs(paths.roots?.length ? paths.roots : paths.projects ? [paths.projects] : []);
  const out = [];
  for (const root of roots) out.push(...filesTwoDeep(root, name => name.endsWith('.jsonl')));
  return sortPaths(out);
}

export const parse = claude.parse;
export const build = claude.build;

export function render(all, clock, userLabel, name = 'Qoder') {
  return claude.render(all, clock, userLabel, name);
}

export function rawFiles(paths, key) {
  return files(paths).filter(p => basename(p, '.jsonl').startsWith(key));
}

export const companions = claude.companions;

export default { id: 'qoder', folder: 'Qoder', name: 'Qoder', version: 1, locate, files, parse, build, render, rawFiles, companions };
