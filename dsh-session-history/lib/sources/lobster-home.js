// LobsterAI 的位置。新版 LobsterAI 内嵌 DSH 引擎，启动它时把 DSH_HOME 改成 <应用数据>/LobsterAI/dsh-profile、
// DSH_AGENTS_HOME 改成其下的 agents-home。插件和它调起的命令都会继承这两个变量，
// 所以 DSH 来源要认出它们是 LobsterAI 的，别把 LobsterAI 的会话当成 DSH 的。
import { basename, dirname, join, resolve } from 'node:path';
import { home, expand } from '../files.js';

/** Electron 应用数据目录：macOS ~/Library/Application Support，Windows %APPDATA%，Linux ~/.config。 */
export function appData(env = process.env) {
  if (process.platform === 'darwin') return join(home(), 'Library/Application Support');
  if (process.platform === 'win32') return env.APPDATA || join(home(), 'AppData/Roaming');
  return env.XDG_CONFIG_HOME ? expand(env.XDG_CONFIG_HOME) : join(home(), '.config');
}

export const lobsterBase = (env = process.env) => join(appData(env), 'LobsterAI');

const fold = path => (process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path));

/** 这个 DSH_HOME 是不是 LobsterAI 内嵌引擎的（默认位置，或改过应用数据目录后的 …/LobsterAI/dsh-profile）。 */
export function isLobsterDshHome(path, env = process.env) {
  if (!path) return false;
  const p = expand(path);
  if (fold(p) === fold(join(lobsterBase(env), 'dsh-profile'))) return true;
  return basename(p).toLowerCase() === 'dsh-profile' && basename(dirname(p)).toLowerCase() === 'lobsterai';
}

/** LobsterAI 内嵌引擎的数据目录：正在它里面运行时以环境变量为准，否则用默认位置。 */
export function lobsterDshHome(env = process.env) {
  return isLobsterDshHome(env.DSH_HOME, env) ? expand(env.DSH_HOME) : join(lobsterBase(env), 'dsh-profile');
}

/** 插件此刻的宿主：LobsterAI 内嵌的 DSH，还是 DSH 本身。 */
export const hostAgent = (env = process.env) => (isLobsterDshHome(env.DSH_HOME, env) ? 'lobsterai' : 'dsh');
