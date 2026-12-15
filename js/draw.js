// 추첨 규칙. 화면과 저장소에 의존하지 않는 순수 함수만 둔다.
export const TEAMS = ['A', 'B'];
export const TEAM_LABEL = { A: '1팀', B: '2팀' };
export const POSITIONS = ['TOP', 'JUNGLE', 'MID', 'BOTTOM', 'SUPPORT'];
export const POSITION_LABEL = { TOP: '탑', JUNGLE: '정글', MID: '미드', BOTTOM: '바텀', SUPPORT: '서포터' };
export const PLAYER_COUNT = 10;
export const TEAM_SIZE = 5;

export class DrawError extends Error {}

// 편향 없는 0 이상 max 미만 난수
export function randomInt(max) {
  const limit = Math.floor(2 ** 32 / max) * max;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf); while (buf[0] >= limit);
  return buf[0] % max;
}

export function shuffle(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const nameKey = (name) => name.trim().toLowerCase();

export function duplicateIndexes(players) {
  const seen = new Map();
  players.forEach((p, i) => {
    const key = nameKey(p.name);
    if (key) seen.set(key, [...(seen.get(key) || []), i]);
  });
  return new Set([...seen.values()].filter((v) => v.length > 1).flat());
}

export function assertPlayersReady(players) {
  const filled = players.filter((p) => p.name.trim()).length;
  if (filled < PLAYER_COUNT) throw new DrawError(`참가자 ${PLAYER_COUNT}명을 모두 입력해 주세요. 지금은 ${filled}명입니다.`);
  const dup = [...duplicateIndexes(players)];
  if (dup.length) throw new DrawError(`이름이 중복되었습니다: ${players[dup[0]].name}`);
}

export const hasTeams = (players) => players.every((p) => p.team);

function hasLockConflict(members) {
  const locks = members.map((p) => p.posLock).filter(Boolean);
  return new Set(locks).size !== locks.length;
}

// 고정 조건을 만족하는 모든 5:5 조합 (최대 252개). 각 값은 1팀에 속하는 참가자 비트마스크
export function validSplits(players) {
  const result = [];
  for (let mask = 0; mask < 1 << PLAYER_COUNT; mask++) {
    const inA = (_, i) => Boolean(mask & (1 << i));
    const a = players.filter(inA);
    if (a.length !== TEAM_SIZE) continue;
    const b = players.filter((p, i) => !inA(p, i));
    if (a.some((p) => p.teamLock === 'B') || b.some((p) => p.teamLock === 'A')) continue;
    if (hasLockConflict(a) || hasLockConflict(b)) continue;
    result.push(mask);
  }
  return result;
}

// 고정 설정을 바꾼 결과가 유효한지 검사한다.
export function assertLocksValid(players) {
  for (const t of TEAMS) {
    if (players.filter((p) => p.teamLock === t).length > TEAM_SIZE) {
      throw new DrawError(`${TEAM_LABEL[t]}에는 ${TEAM_SIZE}명까지만 고정할 수 있습니다.`);
    }
    if (hasTeams(players) && hasLockConflict(players.filter((p) => p.team === t))) {
      throw new DrawError('한 팀에서 같은 포지션을 2명 이상 고정할 수 없습니다.');
    }
  }
  if (!validSplits(players).length) {
    throw new DrawError('이 고정 조건으로는 팀을 나눌 수 없습니다. 같은 포지션 고정은 팀당 1명까지입니다.');
  }
}

export function drawTeams(players) {
  assertPlayersReady(players);
  const splits = validSplits(players);
  if (!splits.length) throw new DrawError('지금의 고정 조건으로는 팀을 나눌 수 없습니다.');
  const mask = splits[randomInt(splits.length)];
  return players.map((p, i) => ({ ...p, team: mask & (1 << i) ? 'A' : 'B', pos: null }));
}

export function drawPositions(players, teams = TEAMS) {
  assertPlayersReady(players);
  if (!hasTeams(players)) throw new DrawError('팀을 먼저 추첨해 주세요.');
  const next = players.map((p) => ({ ...p }));
  for (const t of teams) {
    const members = next.filter((p) => p.team === t);
    if (hasLockConflict(members)) throw new DrawError(`${TEAM_LABEL[t]}에 같은 포지션이 2명 이상 고정되어 있습니다.`);
    const locked = members.map((p) => p.posLock).filter(Boolean);
    const rest = shuffle(POSITIONS.filter((pos) => !locked.includes(pos)));
    members.forEach((p) => { p.pos = p.posLock || rest.pop(); });
  }
  return next;
}

// 두 사람의 자리(팀, 포지션)를 맞바꾼다. 새 자리와 맞지 않는 고정은 해제한다.
export function swapPlayers(players, i, j) {
  const next = players.map((p) => ({ ...p }));
  const [a, b] = [next[i], next[j]];
  [a.team, b.team] = [b.team, a.team];
  [a.pos, b.pos] = [b.pos, a.pos];
  for (const p of [a, b]) {
    if (p.teamLock && p.teamLock !== p.team) p.teamLock = null;
    const clash = next.some((o) => o !== p && o.team === p.team && o.posLock === p.posLock);
    if (p.posLock && ((p.pos && p.pos !== p.posLock) || clash)) p.posLock = null;
  }
  return next;
}
