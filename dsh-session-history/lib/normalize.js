// 检索归一化：繁转简、全角转半角、英文小写。只用于匹配，原文不改字。
import { ConverterBuilder } from 'opencc-js/core';
import * as t2cn from 'opencc-js/preset/t2cn';

let toSimple;
const wide = text => text.replace(/[！-～　]/g, ch => ch === '　' ? ' ' : String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));

export function norm(text) {
  toSimple ??= ConverterBuilder(t2cn)({ from: 't', to: 'cn' });
  return wide(toSimple(text)).toLowerCase();
}

// 归一化后得到这个字的各种原字（體→体、髮／發→发），从繁简对照表里反查；词语级的对照也按字拆开收。
let origins;
function originsOf(ch) {
  if (!origins) {
    origins = new Map();
    const read = x => {
      if (Array.isArray(x)) return x.forEach(read);
      for (const pair of String(x).split('|')) {
        const [from, to] = pair.split(' ').map(s => [...(s || '')]);
        if (to && from.length === to.length) from.forEach((c, i) => { if (c !== to[i]) { if (!origins.has(to[i])) origins.set(to[i], new Set()); origins.get(to[i]).add(c); } });
      }
    };
    read(t2cn.to.cn);
  }
  return origins.get(ch) || [];
}

/** 在没归一化的原文（已转小写）里粗找这个词的正则：每个字容许繁体，空格容许全角。只会多找，不会漏。 */
export function loosely(word) {
  const esc = c => c.replace(/[\\\]^$.*+?()[{}|]/g, '\\$&');
  const json = { '"': '\\\\*"', '\\': '\\\\+', '/': '\\\\?/' }; // 原始记录是 JSON：引号、反斜杠、斜杠前可能多出转义
  return [...word].map(c => { if (json[c]) return json[c]; const all = c === ' ' ? [' ', '\u3000'] : [c, ...originsOf(c)]; return all.length > 1 ? `(?:${all.map(esc).join('|')})` : esc(c); }).join('');
}

const charCache = new Map();
export function normChar(ch) {
  let value = charCache.get(ch);
  if (value === undefined) {
    value = norm(ch);
    if (charCache.size > 8192) charCache.clear();
    charCache.set(ch, value);
  }
  return value;
}
