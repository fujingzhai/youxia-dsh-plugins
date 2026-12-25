// sql：对索引只读执行一条 SQL，给固定命令做不了的查询——按时间统计、跨会话汇总、按位置取一段。
// 只读打开（写不进去），结果按行数与字符预算截断。另附 norm() 函数，与检索同一套归一化（繁转简、全角转半角、小写）。
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { layout, loadConfig } from './config.js';
import { norm } from './normalize.js';
import { UsageError, budgeted } from './recall.js';
import { TEXT } from './events.js';

/** 生成表结构说明：role 示例与筛选提示跟随当前配置的 userLabel，并说明各来源的标签与报错归类口径。 */
export function schemaText(home) {
  const label = home ? loadConfig(home).userLabel : '用户';
  const esc = s => s.replaceAll("'", "''");
  const marks = [...new Set([label, '用户'].filter(Boolean))];
  const userFilter = marks.length > 1
    ? `(${marks.map(m => `instr(role,'${esc(m)}')>0`).join(' OR ')})`
    : `instr(role,'${esc(marks[0])}')>0`;
  const legacy = label === '用户' ? '' : '，旧日志可能含「用户」';
  return `索引（state/index.sqlite3）的表，只读：

sessions  会话目录，一行一场：agent（日志文件夹名，如 Claude）、session（会话 ID）、first_day／last_day（YYYY-MM-DD，按日界归日）、
          first_clock／last_clock（HH:MM）、turns（发言轮数）、user_turns、chunks、chars、title、title_norm
chunks    对话日志切块（长发言切成至多 1200 字、相邻重叠 160 字）：id（块 ID，get 用前 10 位）、agent、session、day、clock、
          turn（日志文件内第几条发言）、part（同一发言的第几块）、role（说话人标签，如「🧑 ${label}」「${label}」「🤖 Claude」「Pi」；
          Codex／Pi 不带 emoji${legacy}，按用户发言筛用 ${userFilter}）、path（日志相对路径）、
          start／end（日志行号）、body（原文）、normalized（归一化文本，匹配用它）
events    工具记录（工具调用、工具返回、思考、报错、压缩摘要）的摘要，一行一条：id（t 开头，get 用）、agent、session、day、
          ms（毫秒时间戳）、kind（类别：工具调用／工具返回／思考／报错／压缩摘要；多数 agent 的工具失败记在「工具返回」里，
          极少单列「报错」，查报错须兼搜 body）、tool（工具名，只有工具调用有）、fid、line（归档文件里的行号）、body（摘要原文）、
          normalized（归一化文本，与 body 的小写相同时为空；匹配用 ${TEXT.replaceAll('e.', '')}。以往检索本工具的命令与输出
          在这里抹成空格，免得把检索记录当成事情本身；body 仍是原样）
evfiles   工具记录来自哪个归档文件：fid、agent、file（archive/<agent>/ 下的文件名）
memories  Claude Code 记忆文件：path、day、head（描述）
heads     会话的原生标题：path、agent、session、title

函数 norm(文本)：与检索相同的归一化，用于 instr(normalized, norm('關鍵詞'))。

例：
  每月各 agent 的会话数：
    SELECT substr(first_day,1,7) AS 月, agent, count(*) FROM sessions GROUP BY 1, 2 ORDER BY 1 DESC, 3 DESC
  某词在哪些天被提到（对话）：
    SELECT day, count(*) FROM chunks WHERE instr(normalized, norm('openconnect'))>0 GROUP BY day ORDER BY day
  某场会话里跑过的命令（按时间）：
    SELECT id, datetime(ms/1000,'unixepoch','localtime'), substr(body,1,120) FROM events WHERE session='4d337c45' AND tool='Bash' ORDER BY ms
  报错最多的会话：
    SELECT agent, session, count(*) n FROM events WHERE kind='报错' OR instr(lower(body),'error')>0 GROUP BY 1,2 ORDER BY n DESC LIMIT 10`;
}

export const SCHEMA_TEXT = schemaText();

const cell = (value, width) => {
  if (value === null || value === undefined) return '';
  const text = typeof value === 'object' ? (value instanceof Uint8Array ? `<${value.length} 字节>` : JSON.stringify(value)) : String(value);
  const flat = text.replace(/\s+/g, ' ');
  return flat.length > width ? flat.slice(0, width - 1) + '…' : flat;
};

export function sql(home, args) {
  if (args.schema) return schemaText(home);
  const query = String(args.query || '').trim();
  if (!query) throw new UsageError('用法：sql "SELECT …"；sql --schema 看表结构与示例');
  const path = layout(home).index;
  if (!existsSync(path)) throw new UsageError('还没有索引：先跑一次 refresh。');
  const db = new DatabaseSync(path, { readOnly: true, timeout: 10000 });
  try {
    db.exec('PRAGMA query_only=1');
    db.function('norm', { deterministic: true }, text => norm(String(text ?? '')));
    let stmt;
    try { stmt = db.prepare(query); } catch (error) { throw new UsageError(`SQL 有误：${error.message}`); }
    const rows = [];
    let more = false;
    try {
      for (const row of stmt.iterate()) {
        if (rows.length >= args.limit) { more = true; break; }
        rows.push(row);
      }
    } catch (error) { throw new UsageError(`执行出错：${error.message}`); }
    if (!rows.length) return '（无结果）';
    const columns = Object.keys(rows[0]);
    const lines = [columns.join('\t'), ...rows.map(r => columns.map(c => cell(r[c], args.width)).join('\t'))];
    const note = more ? `\n（只列前 ${args.limit} 行；加 --limit 或在 SQL 里汇总）` : '';
    return budgeted(lines, args.budget - note.length, '行') + note;
  } finally { db.close(); }
}
