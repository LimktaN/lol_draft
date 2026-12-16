"""여러 명이 함께 쓰는 상황. 테스트용 저장소를 공유하는 창을 사람 수만큼 연다."""
from playwright.sync_api import expect


def test_ten_people_see_the_same_result(make_context, open_draft):
    context = make_context()
    people = [open_draft(context) for _ in range(10)]
    people[0].draw_all()
    people[3].champion("아리").click()

    expected = people[0].board()
    for person in people:
        expect(person.feed).to_contain_text("아리")
        expect(person.banned).to_contain_text("아리")
        assert person.board() == expected


def test_late_draw_does_not_overwrite_first_result(make_context, open_draft):
    late = open_draft(make_context())
    late.draw_all()
    # 다른 사람의 결과가 저장됐지만 아직 이 화면에는 도착하지 않은 순간을 만든다.
    saved = late.page.evaluate("""() => {
        const key = 'lol-draft-local:state';
        const state = JSON.parse(localStorage.getItem(key));
        state.rev += 1;
        state.players.reverse();
        localStorage.setItem(key, JSON.stringify(state));
        return localStorage.getItem(key);
    }""")
    logs = late.feed.locator("li").count()
    late.id("draw-teams").click()

    expect(late.message).to_contain_text("다른 사람이 먼저 조작했습니다")
    assert late.page.evaluate("localStorage.getItem('lol-draft-local:state')") == saved
    expect(late.feed.locator("li")).to_have_count(logs)


def test_open_swap_is_cancelled_when_seats_change(make_context, open_draft):
    context = make_context()
    first, other = open_draft(context), open_draft(context)
    first.draw_all()
    expect(other.seats("A").first).to_contain_text("탑")
    other.seat_button("A", 0).click()
    expect(other.swap).to_be_visible()
    first.draw_teams()
    expect(other.swap).to_be_hidden()


def test_typing_is_not_overwritten_by_others(make_context, open_draft):
    context = make_context()
    first, other = open_draft(context), open_draft(context)
    other.id("name-0").press_sequentially("입력중")
    first.champion("아리").click()
    expect(other.banned).to_contain_text("아리")
    expect(other.id("name-0")).to_have_value("입력중")
