// 모두가 함께 보는 상태. 실제 저장은 backend가 맡는다.
import { DrawError, PLAYER_COUNT, POSITIONS, TEAMS } from './draw.js';

export const NAME_MAX = 12;
export const CHAT_MAX = 200;
const LOG_MAX = 100;

export const emptyPlayer = () => ({ name: '', teamLock: null, posLock: null, team: null, pos: null });
export const emptyPlayers = () => Array.from({ length: PLAYER_COUNT }, emptyPlayer);

// 데이터베이스는 null과 빈 목록을 저장하지 않으므로 읽을 때 채운다.
export function normalize(raw) {
  const pick = (v, allowed) => (allowed.includes(v) ? v : null);
  return {
    rev: Number(raw?.rev) || 0,
    players: emptyPlayers().map((_, i) => {
      const r = raw?.players?.[i] || {};
      return {
        name: String(r.name ?? '').slice(0, NAME_MAX),
        teamLock: pick(r.teamLock, TEAMS),
        posLock: pick(r.posLock, POSITIONS),
        team: pick(r.team, TEAMS),
        pos: pick(r.pos, POSITIONS),
      };
    }),
    banned: Object.values(raw?.banned || {}).filter((v) => typeof v === 'string'),
  };
}

const params = new URLSearchParams(location.search);
const isDevHost = ['localhost', '127.0.0.1'].includes(location.hostname);
export const isLocal = isDevHost && params.get('backend') === 'local';

let backend;
let state = null;
let queue = Promise.resolve();

export const getState = () => state;

export async function connect({ onState, onConnection, onError }) {
  backend = await import(isLocal ? './backend-local.js' : './backend-firebase.js');
  backend.onConnection(onConnection);
  backend.onState((raw) => { state = normalize(raw); onState(state); }, onError);
}

// change(state)가 바뀔 부분을 돌려주면 최신 상태에 적용한다. 바꿀 것이 없으면 null을 돌려준다.
// seenRev를 주면 그 사이 다른 사람이 자리를 바꾼 경우 저장하지 않는다.
export function update(change, { seenRev = null, bump = false } = {}) {
  const run = async () => {
    let failure = null;
    const committed = await backend.transact((raw) => {
      failure = null;
      try {
        const current = normalize(raw);
        if (seenRev !== null && current.rev !== seenRev) {
          throw new DrawError('방금 다른 사람이 먼저 조작했습니다. 바뀐 결과를 확인해 주세요.');
        }
        const patch = change(current);
        if (!patch) return undefined;
        return { ...current, ...patch, rev: current.rev + (bump || seenRev !== null ? 1 : 0) };
      } catch (e) {
        failure = e;
        return undefined;
      }
    });
    if (failure) throw failure;
    return committed;
  };
  // 한 창에서 이어진 조작은 누른 순서대로 처리한다.
  const result = queue.then(run);
  queue = result.catch(() => {});
  return result;
}

export const onFeed = (...args) => backend.onFeed(...args);
export const addLog = (nick, text) => backend.addFeed('logs', { nick, text: text.slice(0, LOG_MAX) });
export const addChat = (nick, text) => backend.addFeed('chat', { nick, text: text.slice(0, CHAT_MAX) });
export const clearChat = () => backend.clearFeed('chat');
export const clearLogs = () => backend.clearFeed('logs');
