import {
  TEAMS, TEAM_LABEL, POSITIONS, POSITION_LABEL, PLAYER_COUNT, DrawError,
  assertLocksValid, drawPositions, drawTeams, duplicateIndexes, hasTeams, swapPlayers,
} from './draw.js';
import {
  CHAT_MAX, NAME_MAX, addChat, addLog, clearChat, clearLogs, connect, emptyPlayer, emptyPlayers, getState, isLocal, onFeed, update,
} from './store.js';
import { loadChampions, matches } from './champions.js';
import { positionIcon } from './icons.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

let swapIndex = null;
let champions = [];
let connected = false;
let busy = false;

/* ---------- 공통 ---------- */
function say(text, isError = false, target = 'message') {
  $(target).textContent = text;
  $(target).classList.toggle('error', isError);
}

function confirmThen(text, action) {
  const dialog = $('confirm');
  $('confirm-text').textContent = text;
  dialog.querySelector('form').onsubmit = (e) => { if (e.submitter?.value === 'ok') action(); };
  dialog.showModal();
}

function showConnection(text, isOk) {
  $('connection').textContent = text;
  $('connection').classList.toggle('ok', isOk);
}

/* ---------- 닉네임 ---------- */
const NICK_KEY = 'lol-draft-nick';
const storage = isLocal ? sessionStorage : localStorage; // 테스트에서는 창마다 다른 사람으로 본다
let nick = (storage.getItem(NICK_KEY) || '').slice(0, NAME_MAX);
let nickRequest = null;

function showNick() {
  $('nick-label').textContent = nick ? `닉네임: ${nick}` : '닉네임 없음';
  $('nick-change').textContent = nick ? '변경' : '정하기';
}

// 닉네임을 받으면 true, 취소하면 false
function askNick() {
  nickRequest ??= new Promise((resolve) => {
    const dialog = $('nick-dialog');
    $('nick-input').value = nick;
    const finish = (ok) => { nickRequest = null; if (dialog.open) dialog.close(); resolve(ok); };
    $('nick-form').onsubmit = (e) => {
      e.preventDefault();
      const value = $('nick-input').value.trim();
      if (!value) { $('nick-input').value = ''; $('nick-input').reportValidity(); return; }
      nick = value;
      storage.setItem(NICK_KEY, nick);
      showNick();
      finish(true);
    };
    $('nick-cancel').onclick = () => finish(false);
    dialog.oncancel = () => finish(false);
    dialog.showModal();
  });
  return nickRequest;
}
const ensureNick = async () => Boolean(nick) || askNick();
$('nick-change').addEventListener('click', askNick);

/* ---------- 조작 ---------- */
// 자리를 바꾸는 조작은 앞선 조작이 저장될 때까지 다시 누를 수 없게 한다.
function setBusy(value) {
  busy = value;
  for (const id of ['draw-teams', 'draw-pos-all', 'draw-pos-A', 'draw-pos-B']) $(id).disabled = value;
}

// 모든 조작은 여기를 거친다: 닉네임 확인 → 최신 상태에 적용 → 조작 기록
async function operate(change, { log, done, exclusive = false, bump = false, target = 'message' }) {
  const state = getState();
  const redraw = () => getState() && render(getState());
  if (!state || !connected) {
    say('아직 실시간 연결이 되지 않았습니다. 잠시 후 다시 시도해 주세요.', true, target);
    redraw();
    return false;
  }
  const locks = exclusive || bump;
  if (locks && busy) return false;
  if (locks) setBusy(true);
  try {
    if (!(await ensureNick())) { redraw(); return false; }
    const saved = await update(change, { bump, seenRev: exclusive ? state.rev : null });
    if (!saved) { redraw(); return false; }
    say(done || '', false, target);
    await addLog(nick, log);
    return true;
  } catch (e) {
    if (e instanceof DrawError) say(e.message, true, target);
    else { console.error(e); say('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.', true, target); }
    redraw();
    return false;
  } finally {
    if (locks) setBusy(false);
  }
}

const patchPlayer = (players, index, patch) => players.map((p, i) => (i === index ? { ...p, ...patch } : p));

/* ---------- 참가자 ---------- */
function parseNames(text) {
  const names = text.split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
  if (!names.length) throw new DrawError('분배할 이름을 입력해 주세요.');
  if (names.length > PLAYER_COUNT) throw new DrawError(`이름은 ${PLAYER_COUNT}개까지 입력할 수 있습니다. 지금은 ${names.length}개입니다.`);
  const long = names.find((n) => n.length > NAME_MAX);
  if (long) throw new DrawError(`이름은 ${NAME_MAX}자까지 입력할 수 있습니다: ${long.slice(0, 20)}`);
  const dup = [...duplicateIndexes(names.map((name) => ({ name })))];
  if (dup.length) throw new DrawError(`이름이 중복되었습니다: ${names[dup[0]]}`);
  return names;
}

$('bulk').addEventListener('submit', async (e) => {
  e.preventDefault();
  let names;
  try { names = parseNames($('bulk-names').value); } catch (err) { say(err.message, true, 'players-message'); return; }
  const ok = await operate(({ players }) => {
    // 계속 참가하는 사람의 고정 설정은 유지한다.
    const before = new Map(players.filter((p) => p.name).map((p) => [p.name, p]));
    return {
      players: emptyPlayers().map((p, i) => {
        const old = before.get(names[i]);
        return { ...p, name: names[i] ?? '', teamLock: old?.teamLock ?? null, posLock: old?.posLock ?? null };
      }),
    };
  }, {
    bump: true,
    target: 'players-message',
    log: `참가자 ${names.length}명을 분배했습니다.`,
    done: `${names.length}명을 채웠습니다.${names.length < PLAYER_COUNT ? ` ${PLAYER_COUNT - names.length}명이 더 필요합니다.` : ' 이제 팀을 추첨하세요.'}`,
  });
  if (ok) $('bulk-names').value = '';
});

function lockSelect(index, field, label, options) {
  const select = el('select', { ariaLabel: `참가자 ${index + 1} ${label}` });
  select.dataset.testid = `${field}-${index}`;
  select.append(el('option', { value: '', textContent: label }));
  for (const [value, text] of options) select.append(el('option', { value, textContent: `${text} 고정` }));
  select.addEventListener('change', () => {
    const value = select.value || null;
    const who = getState()?.players[index].name || `참가자 ${index + 1}`;
    const text = options.find(([v]) => v === value)?.[1];
    operate(({ players }) => {
      const next = patchPlayer(players, index, { [field]: value });
      assertLocksValid(next);
      return { players: next };
    }, {
      target: 'players-message',
      log: text ? `${who}: ${text} 고정` : `${who}: ${field === 'teamLock' ? '팀' : '포지션'} 고정 해제`,
      done: '고정 설정은 다음 추첨부터 적용됩니다.',
    });
  });
  return select;
}

const rows = Array.from({ length: PLAYER_COUNT }, (_, i) => {
  const name = el('input', { maxLength: NAME_MAX, autocomplete: 'off', placeholder: `참가자 ${i + 1}`, ariaLabel: `참가자 ${i + 1} 이름` });
  name.dataset.testid = `name-${i}`;
  name.addEventListener('change', () => {
    const value = name.value.trim();
    operate(({ players }) => (players[i].name === value ? null : { players: patchPlayer(players, i, { name: value }) }), {
      target: 'players-message',
      log: value ? `참가자 ${i + 1}: ${value}` : `참가자 ${i + 1} 이름을 지웠습니다.`,
    });
  });
  name.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) (rows[i + 1]?.name ?? $('draw-teams')).focus();
  });
  const teamLock = lockSelect(i, 'teamLock', '팀 랜덤', TEAMS.map((t) => [t, TEAM_LABEL[t]]));
  const posLock = lockSelect(i, 'posLock', '포지션 랜덤', POSITIONS.map((p) => [p, POSITION_LABEL[p]]));
  $('players').append(el('li', {}, name, teamLock, posLock));
  return { name, teamLock, posLock };
});

function renderPlayers({ players }) {
  const dup = duplicateIndexes(players);
  players.forEach((p, i) => {
    const row = rows[i];
    if (document.activeElement !== row.name) row.name.value = p.name; // 입력 중인 칸은 덮어쓰지 않는다
    row.name.setAttribute('aria-invalid', dup.has(i));
    row.teamLock.value = p.teamLock || '';
    row.posLock.value = p.posLock || '';
    row.teamLock.classList.toggle('on', Boolean(p.teamLock));
    row.posLock.classList.toggle('on', Boolean(p.posLock));
  });
  const filled = players.filter((p) => p.name).length;
  $('player-count').textContent = `${filled}/${PLAYER_COUNT}명${dup.size ? ' · 이름 중복' : ''}`;
}

/* ---------- 대진 ---------- */
function seat(player, index) {
  const badge = el('span', { className: 'pos' });
  if (player.pos) {
    badge.innerHTML = positionIcon(player.pos);
    badge.append(el('span', { textContent: POSITION_LABEL[player.pos] }));
  }
  const name = el('span', { className: 'name', textContent: player.name || '(이름 없음)' });
  const selecting = swapIndex !== null;
  const selected = swapIndex === index;
  const li = el('li', {}, badge, name);
  li.classList.toggle('selected', selected);
  // 맞교환은 상대 팀과만 하므로 같은 팀에는 버튼을 보여주지 않는다.
  if (selecting && !selected && player.team === getState().players[swapIndex].team) return li;
  const button = el('button', {
    type: 'button',
    className: `seat-button small${selected ? ' accent' : ''}`,
    textContent: !selecting ? '교체' : selected ? '선택됨' : '맞교환',
    ariaLabel: `${player.name} ${selecting ? '맞교환' : '교체'}`,
  });
  button.addEventListener('click', () => onSeatClick(index));
  li.append(button);
  return li;
}

const seatKey = (players, t) => players.map((p, i) => (p.team === t ? `${i}:${p.pos}` : '')).join('|');
let shown = null;

function animateSeats(t) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  [...$(`team-${t}`).children].forEach((li, i) => li.animate(
    [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
    { duration: 220, delay: i * 70, fill: 'backwards', easing: 'ease-out' },
  ));
}

function renderBoard({ players, rev }) {
  const ready = hasTeams(players);
  // 다른 사람이 자리를 바꿨다면 고르던 교체는 취소한다.
  if (!ready || (shown && shown.rev !== rev)) swapIndex = null;
  for (const t of TEAMS) {
    const order = (p) => (p.pos ? POSITIONS.indexOf(p.pos) : 0);
    const members = players.map((p, i) => [p, i]).filter(([p]) => p.team === t).sort(([a], [b]) => order(a) - order(b));
    $(`team-${t}`).replaceChildren(...(ready
      ? members.map(([p, i]) => seat(p, i))
      : Array.from({ length: 5 }, () => el('li', { className: 'empty' }, el('span', { className: 'pos' }), el('span', { className: 'name', textContent: '추첨 전' })))));
    if (ready && shown && shown.rev !== rev && shown[t] !== seatKey(players, t)) animateSeats(t);
  }
  shown = { rev, A: seatKey(players, 'A'), B: seatKey(players, 'B') };
  $('swap').hidden = swapIndex === null;
  if (swapIndex !== null) $('swap-text').textContent = `${players[swapIndex].name}: 맞교환할 상대 팀 사람을 누르거나 새 이름을 입력하세요.`;
}

function onSeatClick(index) {
  if (swapIndex === null || swapIndex === index) {
    swapIndex = swapIndex === index ? null : index;
    $('swap-name').value = '';
    renderBoard(getState());
    return;
  }
  const from = swapIndex;
  const [a, b] = [getState().players[from].name, getState().players[index].name];
  operate(({ players }) => ({ players: swapPlayers(players, from, index) }), {
    exclusive: true,
    log: `${a}, ${b} 자리를 맞바꿨습니다.`,
    done: `${a}, ${b} 자리를 맞바꿨습니다. 새 자리와 맞지 않는 고정은 해제됩니다.`,
  });
}

$('swap').addEventListener('submit', (e) => {
  e.preventDefault();
  const index = swapIndex;
  const name = $('swap-name').value.trim();
  if (!name) { say('새 참가자 이름을 입력해 주세요.', true); return; }
  const before = getState().players[index].name;
  operate(({ players }) => {
    // 고정은 사람에게 걸린 조건이므로 새 인원에게 물려주지 않는다.
    const next = patchPlayer(players, index, { name, teamLock: null, posLock: null });
    if (duplicateIndexes(next).has(index)) throw new DrawError(`이미 있는 이름입니다: ${name}`);
    return { players: next };
  }, { exclusive: true, log: `${before} 대신 ${name} 참가자로 교체했습니다.`, done: `${before} 대신 ${name} 참가자가 들어왔습니다.` });
});
$('swap-cancel').addEventListener('click', () => { swapIndex = null; renderBoard(getState()); });

const runDraw = (draw, log, done) => operate(({ players }) => ({ players: draw(players) }), { exclusive: true, log, done });
$('draw-teams').addEventListener('click', () => runDraw(drawTeams, '팀을 추첨했습니다.', '팀을 추첨했습니다. 이어서 포지션을 추첨하세요.'));
$('draw-pos-all').addEventListener('click', () => runDraw((p) => drawPositions(p), '양 팀 포지션을 추첨했습니다.', '양 팀 포지션을 추첨했습니다.'));
for (const t of TEAMS) {
  const text = `${TEAM_LABEL[t]} 포지션을 추첨했습니다.`;
  $(`draw-pos-${t}`).addEventListener('click', () => runDraw((p) => drawPositions(p, [t]), text, text));
}

/* ---------- 사용 불가 챔피언 ---------- */
function toggleBan(id) {
  const ban = !getState()?.banned.includes(id);
  const name = champions.find((c) => c.id === id)?.name ?? id;
  operate(({ banned }) => {
    // 두 사람이 같은 챔피언을 동시에 눌러도 서로 취소되지 않는다.
    if (banned.includes(id) === ban) return null;
    return { banned: ban ? [...banned, id] : banned.filter((b) => b !== id) };
  }, { target: 'ban-message', log: ban ? `${name} 사용 불가` : `${name} 사용 불가 해제` });
}

function champButton(c, banned) {
  const button = el('button', { type: 'button', title: c.name },
    el('img', { src: c.image, alt: '', loading: 'lazy', width: 48, height: 48 }), el('span', { textContent: c.name }));
  button.dataset.id = c.id;
  button.setAttribute('aria-pressed', banned);
  button.addEventListener('click', () => toggleBan(c.id));
  return button;
}

function renderBanned({ banned }) {
  const byId = new Map(champions.map((c) => [c.id, c]));
  $('ban-count').textContent = `${banned.length}명`;
  $('banned').replaceChildren(...banned.map((id) => {
    const c = byId.get(id);
    const button = el('button', { type: 'button', ariaLabel: `${c?.name ?? id} 해제` });
    if (c) button.append(el('img', { src: c.image, alt: '', width: 32, height: 32 }));
    button.append(el('span', { textContent: c?.name ?? id }), el('span', { className: 'x', textContent: '✕' }));
    button.addEventListener('click', () => toggleBan(id));
    return el('li', {}, button);
  }));
  for (const b of $('champs').children) b.setAttribute('aria-pressed', banned.includes(b.dataset.id));
}

function renderChampions() {
  const found = champions.filter((c) => matches(c, $('champ-search').value));
  const banned = getState()?.banned ?? [];
  $('champs').replaceChildren(...found.map((c) => champButton(c, banned.includes(c.id))));
  $('champ-status').textContent = champions.length && !found.length ? '검색 결과가 없습니다.' : '';
}
$('champ-search').addEventListener('input', renderChampions);

async function initChampions() {
  $('champ-status').textContent = '챔피언 목록을 불러오는 중입니다.';
  try {
    champions = await loadChampions();
    renderChampions();
    if (getState()) renderBanned(getState());
  } catch (e) {
    console.error(e);
    const retry = el('button', { type: 'button', className: 'quiet small', textContent: '다시 시도' });
    retry.addEventListener('click', initChampions);
    $('champ-status').replaceChildren('챔피언 목록을 불러오지 못했습니다. 인터넷 연결을 확인해 주세요. ', retry);
  }
}

/* ---------- 채팅과 조작 기록 ---------- */
const PAGE = 100;
const feed = { chat: [], logs: [] };
let chatLimit = PAGE;
let stopChat = null;

function timeText(at) {
  const d = new Date(at);
  const time = d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
  return d.toDateString() === new Date().toDateString() ? time : `${d.getMonth() + 1}/${d.getDate()} ${time}`;
}

function renderFeed() {
  const box = $('feed');
  const fromBottom = box.scrollHeight - box.scrollTop - box.clientHeight;
  const items = [...feed.chat.map((m) => ({ ...m, kind: 'chat' })), ...feed.logs.map((m) => ({ ...m, kind: 'log' }))]
    .sort((a, b) => a.at - b.at);
  $('feed-list').replaceChildren(...items.map((m) => el('li', { className: m.kind },
    el('b', { textContent: m.nick }), el('span', { className: 'text', textContent: m.text }),
    el('time', { textContent: timeText(m.at) }))));
  $('feed-empty').hidden = items.length > 0;
  $('chat-more').hidden = feed.chat.length < chatLimit;
  // 맨 아래를 보고 있을 때만 새 글을 따라 내려가고, 위쪽을 읽는 중이면 위치를 지킨다.
  box.scrollTop = fromBottom < 60 ? box.scrollHeight : box.scrollHeight - box.clientHeight - fromBottom;
}

function listenChat() {
  stopChat?.();
  stopChat = onFeed('chat', chatLimit, (items) => { feed.chat = items; renderFeed(); }, onSyncError);
}
$('chat-more').addEventListener('click', () => { chatLimit += PAGE; listenChat(); });

$('chat-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('chat-input').value.trim();
  if (!text) return;
  if (!connected) { say('연결이 끊겨 보내지 못했습니다.', true, 'chat-message'); return; }
  if (!(await ensureNick())) return;
  $('chat-input').value = '';
  try {
    await addChat(nick, text);
    say('', false, 'chat-message');
  } catch (err) {
    console.error(err);
    if (!$('chat-input').value) $('chat-input').value = text;
    say('메시지를 보내지 못했습니다.', true, 'chat-message');
  }
});

/* ---------- 초기화 ---------- */
$('reset-all').addEventListener('click', () => confirmThen('참가자, 팀, 포지션, 사용 불가 챔피언을 모두 지울까요? 채팅은 남습니다.', () => {
  operate(() => ({ players: emptyPlayers(), banned: [] }), { bump: true, log: '전체 초기화했습니다.', done: '전체 초기화했습니다.' });
}));
$('reset-players').addEventListener('click', () => confirmThen('참가자 이름, 고정 설정, 팀과 포지션 결과를 지울까요? 사용 불가 챔피언과 채팅은 남습니다.', () => {
  operate(() => ({ players: emptyPlayers() }), { bump: true, target: 'players-message', log: '참가자를 초기화했습니다.', done: '참가자를 초기화했습니다.' });
}));
$('reset-teams').addEventListener('click', () => confirmThen('팀과 포지션 결과를 지울까요? 참가자 이름과 고정 설정은 남습니다.', () => {
  operate(({ players }) => ({ players: players.map((p) => ({ ...p, team: null, pos: null })) }), { bump: true, log: '팀을 초기화했습니다.', done: '팀을 초기화했습니다.' });
}));
$('reset-positions').addEventListener('click', () => confirmThen('포지션 결과를 지울까요? 팀과 고정 설정은 남습니다.', () => {
  operate(({ players }) => ({ players: players.map((p) => ({ ...p, pos: null })) }), { bump: true, log: '포지션을 초기화했습니다.', done: '포지션을 초기화했습니다.' });
}));
$('reset-banned').addEventListener('click', () => confirmThen('사용 불가 챔피언을 모두 지울까요?', () => {
  operate(() => ({ banned: [] }), { target: 'ban-message', log: '사용 불가 챔피언을 초기화했습니다.', done: '사용 불가 챔피언을 초기화했습니다.' });
}));
$('reset-chat').addEventListener('click', () => confirmThen('채팅과 조작 기록을 모두 지울까요? 되돌릴 수 없습니다.', async () => {
  if (!connected || !(await ensureNick())) return;
  try {
    await clearChat();
  } catch (e) {
    console.error(e);
    say('채팅을 지우지 못했습니다.', true, 'chat-message');
    return;
  }
  try {
    await clearLogs();
    await addLog(nick, '채팅을 초기화했습니다.');
    say('', false, 'chat-message');
  } catch (e) {
    console.error(e);
    say('채팅은 지웠지만 조작 기록은 지우지 못했습니다. Firebase 보안 규칙을 확인해 주세요.', true, 'chat-message');
  }
}));

/* ---------- 진행 순서 ---------- */
const drawLabel = (target, drawn) => `${target} ${drawn ? '재추첨하기' : '추첨하기'}`;

// 다음에 눌러야 할 단계를 강조하고, 끝난 단계에는 완료 표시를 한다.
function renderSteps({ players }) {
  const done = [
    players.every((p) => p.name) && !duplicateIndexes(players).size,
    hasTeams(players),
    hasTeams(players) && players.every((p) => p.pos),
  ];
  $('draw-teams').querySelector('.label').textContent = drawLabel('팀', done[1]);
  $('draw-pos-all').querySelector('.label').textContent = drawLabel('전체 포지션', done[2]);
  for (const t of TEAMS) {
    const drawn = done[1] && players.every((p) => p.team !== t || p.pos);
    $(`draw-pos-${t}`).textContent = drawLabel(`${TEAM_LABEL[t]} 포지션`, drawn);
  }
  const next = done.indexOf(false);
  ['step-players', 'draw-teams', 'draw-pos-all'].forEach((id, i) => {
    $(id).classList.toggle('done', done[i]);
    $(id).classList.toggle('next', i === next);
    if (i === next) $(id).setAttribute('aria-current', 'step'); else $(id).removeAttribute('aria-current');
  });
}
$('step-players').addEventListener('click', () => {
  $('players-title').scrollIntoView({ behavior: 'smooth' });
  $('bulk-names').focus({ preventScroll: true });
});

/* ---------- 시작 ---------- */
function render(state) {
  renderSteps(state);
  renderPlayers(state);
  renderBoard(state);
  renderBanned(state);
}

function onSyncError(e) {
  console.error(e);
  connected = false;
  showConnection('데이터베이스에 접근할 수 없음', false);
  say('데이터베이스 접근이 거부되었습니다. Firebase 보안 규칙이 게시되었는지 확인해 주세요.', true);
}

$('chat-input').maxLength = CHAT_MAX;
for (const id of ['nick-input', 'swap-name']) $(id).maxLength = NAME_MAX;
showNick();
renderBoard({ players: Array.from({ length: PLAYER_COUNT }, emptyPlayer), rev: 0 });
shown = null;
initChampions();

let denied = false;
connect({
  onState: render,
  onConnection: (ok) => {
    if (denied) return;
    connected = ok;
    showConnection(ok ? (isLocal ? '테스트 모드' : '실시간 연결됨') : '연결 중', ok);
  },
  onError: (e) => { denied = true; onSyncError(e); },
}).then(() => {
  listenChat();
  onFeed('logs', 50, (items) => { feed.logs = items; renderFeed(); }, onSyncError);
}).catch((e) => {
  console.error(e);
  showConnection('연결 실패', false);
  say('실시간 서비스에 연결하지 못했습니다. 인터넷 연결을 확인한 뒤 새로고침해 주세요.', true);
});
