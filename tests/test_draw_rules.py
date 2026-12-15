"""추첨 규칙. 화면 없이 js/draw.js의 함수를 브라우저에서 직접 실행한다."""
import pytest

SETUP = """
const d = await import('/js/draw.js');
const make = (locks = {}) => Array.from({ length: 10 }, (_, i) =>
  ({ name: 'P' + i, teamLock: null, posLock: null, team: null, pos: null, ...locks[i] }));
const errorOf = (fn) => { try { fn(); return null; } catch (e) { return e.message; } };
const broken = (players) => ['A', 'B'].some((t) => {
  const m = players.filter((p) => p.team === t);
  return m.length !== 5 || new Set(m.map((p) => p.pos)).size !== 5 || m.some((p) => !p.pos);
});
"""


@pytest.fixture
def run(make_context, server_url):
    page = make_context().new_page()
    page.goto(f"{server_url}/?backend=local")
    return lambda body: page.evaluate(f"async () => {{ {SETUP} {body} }}")


def test_every_draw_has_five_members_and_all_positions(run):
    assert run("""
        let bad = 0;
        for (let i = 0; i < 500; i++) if (broken(d.drawPositions(d.drawTeams(make())))) bad++;
        return bad;""") == 0


def test_locks_are_always_respected(run):
    assert run("""
        const locks = { 0: { teamLock: 'A' }, 1: { teamLock: 'B' }, 2: { posLock: 'MID' }, 3: { posLock: 'MID' } };
        let bad = 0;
        for (let i = 0; i < 500; i++) {
          const r = d.drawPositions(d.drawTeams(make(locks)));
          if (broken(r) || r[0].team !== 'A' || r[1].team !== 'B' || r[2].pos !== 'MID' || r[3].pos !== 'MID') bad++;
        }
        return bad;""") == 0


def test_draw_is_not_biased(run):
    """1팀 배정은 1/2, 포지션은 1/5에 가까워야 한다. 허용 범위는 표준편차의 약 6배."""
    team, pos = run("""
        const team = Array(10).fill(0), pos = {};
        for (let i = 0; i < 5000; i++) {
          const r = d.drawPositions(d.drawTeams(make()));
          r.forEach((p, k) => { if (p.team === 'A') team[k]++; });
          pos[r[0].pos] = (pos[r[0].pos] || 0) + 1;
        }
        return [team, pos];""")
    assert all(abs(n - 2500) < 215 for n in team), team
    assert len(pos) == 5 and all(abs(n - 1000) < 170 for n in pos.values()), pos


def test_single_team_draw_keeps_other_team(run):
    assert run("""
        const before = d.drawPositions(d.drawTeams(make()));
        for (let i = 0; i < 50; i++) {
          const after = d.drawPositions(before, ['A']);
          if (broken(after) || after.some((p, k) => p.team === 'B' && p.pos !== before[k].pos)) return false;
        }
        return true;""")


def test_swap_exchanges_seats_and_drops_conflicting_locks(run):
    assert run("""
        const p = make({ 0: { team: 'A', pos: 'TOP', teamLock: 'A', posLock: 'TOP' }, 1: { team: 'B', pos: 'MID' } });
        const [a, b] = d.swapPlayers(p, 0, 1);
        return [a.team, a.pos, a.teamLock, a.posLock, b.team, b.pos];""") == ["B", "MID", None, None, "A", "TOP"]


@pytest.mark.parametrize("body, message", [
    ("const p = make(); p[9].name = ' '; return errorOf(() => d.drawTeams(p));", "지금은 9명"),
    ("const p = make(); p[9].name = 'p0'; return errorOf(() => d.drawTeams(p));", "이름이 중복"),
    ("return errorOf(() => d.drawPositions(make()));", "팀을 먼저 추첨"),
    ("return errorOf(() => d.assertLocksValid(make({0:{posLock:'TOP'},1:{posLock:'TOP'},2:{posLock:'TOP'}})));", "팀을 나눌 수 없습니다"),
    ("const l = {}; for (let i = 0; i < 6; i++) l[i] = { teamLock: 'A' }; return errorOf(() => d.assertLocksValid(make(l)));", "5명까지만"),
], ids=["9명", "이름중복", "팀없이포지션", "같은포지션3명", "한팀6명"])
def test_invalid_input_is_rejected(run, body, message):
    assert message in run(body)
