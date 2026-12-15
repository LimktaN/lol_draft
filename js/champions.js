// 라이엇 공식 정적 데이터(Data Dragon)
const BASE = 'https://ddragon.leagueoflegends.com';
const INITIALS = [...'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'];

const squash = (s) => s.toLowerCase().replace(/[\s.'&·]/g, '');
const initialsOf = (s) => [...s].map((c) => {
  const code = c.charCodeAt(0) - 0xac00;
  return code >= 0 && code < 11172 ? INITIALS[Math.floor(code / 588)] : c;
}).join('');

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

export async function loadChampions() {
  const [version] = await getJson(`${BASE}/api/versions.json`);
  const { data } = await getJson(`${BASE}/cdn/${version}/data/ko_KR/champion.json`);
  return Object.values(data)
    .map((c) => {
      const name = squash(c.name);
      return { id: c.id, name: c.name, image: `${BASE}/cdn/${version}/img/champion/${c.image.full}`, keys: [name, squash(c.id)], initials: initialsOf(name) };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
}

// 한글 이름, 영문 이름, 초성으로 검색
export function matches(champion, query) {
  const q = squash(query);
  if (!q) return true;
  if ([...q].every((c) => INITIALS.includes(c))) return champion.initials.includes(q);
  return champion.keys.some((k) => k.includes(q));
}
