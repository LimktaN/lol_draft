// Firebase Realtime Database 연결. apiKey는 비밀값이 아니며, 접근 제어는 database.rules.json이 맡는다.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {
  getDatabase, limitToLast, onValue, push, query, ref, remove, runTransaction, serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js';

const db = getDatabase(initializeApp({
  apiKey: 'AIzaSyDPeSLZpk5hZQ0NgWBdVJ4Ndf_2haGK36w',
  authDomain: 'lol-draft-b8799.firebaseapp.com',
  databaseURL: 'https://lol-draft-b8799-default-rtdb.firebaseio.com',
  projectId: 'lol-draft-b8799',
  storageBucket: 'lol-draft-b8799.firebasestorage.app',
  messagingSenderId: '1099069948068',
  appId: '1:1099069948068:web:ec8362f1ffd185682fe631',
}));
const at = (path) => ref(db, `draft/${path}`);

export const onConnection = (fn) => onValue(ref(db, '.info/connected'), (s) => fn(s.val() === true));
export const onState = (fn, fail) => onValue(at('state'), (s) => fn(s.val()), fail);

// fn이 undefined를 돌려주면 저장하지 않는다.
export async function transact(fn) {
  const { committed } = await runTransaction(at('state'), fn, { applyLocally: false });
  return committed;
}

export function onFeed(name, limit, fn, fail) {
  return onValue(query(at(name), limitToLast(limit)), (s) => {
    const items = [];
    s.forEach((c) => { items.push({ id: c.key, ...c.val() }); });
    fn(items);
  }, fail);
}
export const addFeed = (name, item) => push(at(name), { ...item, at: serverTimestamp() });
export const clearFeed = (name) => remove(at(name));
