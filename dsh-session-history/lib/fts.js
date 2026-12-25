// 三字组全文索引（FTS5 trigram）的查法。索引只记「哪几行含有这个三字组」（detail=none、不存正文），比记位置的小六成多；
// 查到的行一律再用 instr 核对原文，所以结果与逐行比对完全一致，只是快。
// 写入与查询的文本都已归一化，分词器自带的大小写折叠要关掉：它把 µ、ς 折成别的字，词表里就对不上了。
// 一两个字的词没有三字组可查：到词表里取以它开头的三字组。正文末尾补两个占位符，词在末尾时也有三字组。
export const END = '\u0001\u0001';
const MAX_TERMS = 3000; // 「的」「开」这类字开头的三字组成千上万，逐行比对反而快

const quote = s => `"${s.replaceAll('"', '""')}"`;

export const createFts = table => `CREATE VIRTUAL TABLE ${table} USING fts5(normalized, content='', tokenize='trigram case_sensitive 1', detail=none, columnsize=0);
  CREATE VIRTUAL TABLE ${table}_vocab USING fts5vocab(${table}, 'row');`;
export const dropFts = table => `DROP TABLE IF EXISTS ${table}_vocab; DROP TABLE IF EXISTS ${table};`;

/** 这个词的 MATCH 表达式；'' 表示肯定没有，null 表示该逐行比对。词须已归一化。 */
export function matchOf(db, table, word) {
  const cps = [...word];
  if (cps.length >= 3) {
    const grams = new Set();
    for (let i = 0; i + 3 <= cps.length; i++) grams.add(quote(cps.slice(i, i + 3).join('')));
    return [...grams].join(' AND ');
  }
  const terms = db.prepare(`SELECT term FROM ${table}_vocab WHERE term>=? AND term<=? LIMIT ${MAX_TERMS + 1}`).all(word, word + '\u{10ffff}\u{10ffff}');
  return terms.length > MAX_TERMS ? null : terms.map(r => quote(r.term)).join(' OR ');
}

/** 索引能不能用：表在，而且与正文同一版。0.7 会重建工具记录却不认得 evterms，那时它是过期的，照旧逐行比对。 */
function has(db, table) {
  if (!db.prepare('SELECT 1 FROM sqlite_master WHERE name=?').get(`${table}_vocab`)) return false;
  return table !== 'evterms' || Number(db.prepare("SELECT value FROM meta WHERE key='events'").get()?.value) >= 3;
}

/** 查这个词要加的 SQL 条件与参数；never 为真表示不必查。 */
export function candidates(db, table, column, word) {
  const expr = has(db, table) ? matchOf(db, table, word) : null;
  if (expr === '') return { never: true };
  return expr === null ? { cond: [], params: [] } : { cond: [`${column} IN (SELECT rowid FROM ${table} WHERE ${table} MATCH ?)`], params: [expr] };
}
