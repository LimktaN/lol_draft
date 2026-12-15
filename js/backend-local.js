// 개발과 자동화 테스트용 저장소. 같은 브라우저의 창끼리만 공유하며 실제 데이터베이스에 접근하지 않는다.
// http://localhost:8123/?backend=local 로 사용한다.
const PREFIX = 'lol-draft-local:';
const channel = new BroadcastChannel('lol-draft-local');
const listeners = new Set();

const read = (name, fallback) => JSON.parse(localStorage.getItem(PREFIX + name)) ?? fallback;
function write(name, value) {
  localStorage.setItem(PREFIX + name, JSON.stringify(value));
  channel.postMessage(name);
  notify(name);
}
const notify = (name) => listeners.forEach((l) => l.name === name && l.run());
channel.onmessage = (e) => notify(e.data);

function listen(name, run) {
  const entry = { name, run };
  listeners.add(entry);
  run();
  return () => listeners.delete(entry);
}

export const onConnection = (fn) => fn(true);
export const onState = (fn) => listen('state', () => fn(read('state', null)));
export async function transact(fn) {
  const next = fn(read('state', null));
  if (next === undefined) return false;
  write('state', next);
  return true;
}
export const onFeed = (name, limit, fn) => listen(name, () => fn(read(name, []).slice(-limit)));
export const addFeed = async (name, item) =>
  write(name, [...read(name, []), { ...item, id: crypto.randomUUID(), at: Date.now() }]);
export const clearFeed = async (name) => write(name, []);
