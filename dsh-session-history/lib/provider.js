// 把数据目录里的 SKILL.md 直接登记进宿主的技能注册表（ctx.skills）：DSH，以及内嵌 DSH 引擎的新版 LobsterAI，
// 装上插件就能用本技能，不必在它们的技能目录里建软链。其他 agent 仍靠软链。
import { readFileSync } from 'node:fs';
import { layout, SKILL_NAME } from './config.js';
import { entryState } from './links.js';
import { pathsOf, byId } from './agents.js';

export const PROVIDER = 'session-history';
// DSH 给打包技能的标准优先级（数字小者胜）。用户技能目录里的同名项（多半就是指向本目录的软链）照旧优先，
// LobsterAI 自己技能目录里的同名项（260）也优先。
export const RANK = 600;
const INVOCATION = { modelInvocable: true, userInvocable: true };

/** 读生成的 SKILL.md：frontmatter 里的名字与描述，以及正文。读不到或不是本技能时返回 null。 */
export function readSkill(home) {
  let text;
  try { text = readFileSync(layout(home).skill, 'utf8'); } catch { return null; }
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) return null;
  const field = key => new RegExp(`^${key}:\\s*(.+)$`, 'm').exec(m[1])?.[1].trim();
  if (field('name') !== SKILL_NAME || !field('description')) return null;
  return { name: SKILL_NAME, description: field('description'), content: m[2].trim() };
}

/** 宿主自己读的技能目录里是否已有指向数据目录的软链：有就不再重复提供（否则宿主会为重名记警告）。 */
export function hostLinked(home, host, config = {}, env = process.env) {
  const source = byId(host, config);
  if (!source) return false;
  return (pathsOf(source, config, env).skills || []).some(dir => ['link', 'shared'].includes(entryState(dir, home).state));
}

/**
 * 技能提供方。host：插件所在的宿主（'dsh' 或 'lobsterai'），用来判断宿主是否已经经软链读到本技能。
 * 列举时不读正文；加载时每次重读，整理后 SKILL.md 有变也是最新的。
 */
export function createProvider(home, { host, config = () => ({}) } = {}) {
  const summary = skill => ({
    name: skill.name, description: skill.description, invocation: INVOCATION, source: 'plugin', provider: PROVIDER,
    path: layout(home).skill, resourceBase: { kind: 'directory', path: home },
  });
  return {
    name: PROVIDER,
    async list() {
      const skill = readSkill(home);
      if (!skill || hostLinked(home, host, config())) return [];
      return [{ ...summary(skill), rank: RANK, locator: { path: layout(home).skill } }];
    },
    async get() {
      const skill = readSkill(home);
      return skill ? { ...summary(skill), content: skill.content } : undefined;
    },
  };
}
