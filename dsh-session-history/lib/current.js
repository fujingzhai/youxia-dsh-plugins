// 认出「正在提问的这场会话」：各家会把自己的会话 ID 放进子进程的环境变量。
// 本场的话刚说过、都在上下文里，搜出来只占位置；search 据此把它从结果里拿掉，只在末尾提一句。
import { sidMatches } from './privacy.js';

const VARS = {
  PI_ROAM_SESSION_ID: 'PiRoam', // Roam 的 where 提示提供会话 ID，由调用者传入。
  CLAUDE_CODE_SESSION_ID: 'Claude', CODEX_THREAD_ID: 'Codex', PI_SESSION_ID: 'Pi', DSH_SESSION_ID: 'DSH', ANTIGRAVITY_CONVERSATION_ID: 'Antigravity',
};

/** [{ agent, session }]：一个 agent 里又起了另一个时会有几场，都在进行中，都算。 */
export function currentSessions(env = process.env) {
  return Object.entries(VARS).filter(([name]) => /^[0-9a-zA-Z_-]{8,}$/.test(env[name] || '')).map(([name, agent]) => ({ agent, session: env[name] }));
}

/** DSH 内核的会话可能归在 LobsterAI 名下，两家不分。 */
const KERNEL = ['DSH', 'LobsterAI'];
export const isCurrent = (current, agent, session) => current.some(c => (c.agent === agent || (KERNEL.includes(c.agent) && KERNEL.includes(agent))) && sidMatches(session, c.session));
