"""여러 명이 함께 쓰는 상황. 테스트용 저장소를 공유하는 창을 사람 수만큼 연다."""
from playwright.sync_api import expect


def test_ten_people_see_the_same_result(make_context, open_draft):
    context = make_context()
    people = [open_draft(context, f"참가자{i}") for i in range(10)]
    people[0].draw_all()
    people[3].champion("아리").click()
    people[7].chat("모두 보이나요?")

    expected = people[0].board()
    for person in people:
        expect(person.feed).to_contain_text("모두 보이나요?")
        expect(person.banned).to_contain_text("아리")
        assert person.board() == expected


def test_late_draw_does_not_overwrite_first_result(make_context, open_draft):
    context = make_context()
    first, late = open_draft(context, "먼저"), open_draft(context, nick=None)
    first.fill_players()
    expect(late.id("player-count")).to_have_text("10/10명")

    late.id("draw-teams").click()  # 닉네임을 묻는 동안 다른 사람이 먼저 추첨한다
    expect(late.id("nick-dialog")).to_be_visible()
    first.draw_teams()
    result = first.board()
    late.id("nick-input").fill("나중")
    late.id("nick-ok").click()

    expect(late.message).to_contain_text("다른 사람이 먼저 조작했습니다")
    assert first.board() == late.board() == result


def test_open_swap_is_cancelled_when_seats_change(make_context, open_draft):
    context = make_context()
    first, other = open_draft(context, "하나"), open_draft(context, "둘")
    first.draw_all()
    expect(other.seats("A").first).to_contain_text("탑")
    other.seat_button("A", 0).click()
    expect(other.swap).to_be_visible()
    first.draw_teams()
    expect(other.swap).to_be_hidden()


def test_typing_is_not_overwritten_by_others(make_context, open_draft):
    context = make_context()
    first, other = open_draft(context, "하나"), open_draft(context, "둘")
    other.id("name-0").press_sequentially("입력중")
    first.champion("아리").click()
    expect(other.banned).to_contain_text("아리")
    expect(other.id("name-0")).to_have_value("입력중")


def test_nickname_is_asked_once_and_logged(make_context, open_draft):
    person = open_draft(make_context(), nick=None)
    person.champion("아리").click()
    person.id("nick-input").fill("영희")
    person.id("nick-ok").click()
    person.champion("가렌").click()
    expect(person.feed.locator("li.log")).to_have_count(2)
    expect(person.feed.locator("li.log b")).to_have_text(["영희", "영희"])
    expect(person.id("nick-dialog")).to_be_hidden()


def test_cancelled_nickname_changes_nothing(make_context, open_draft):
    person = open_draft(make_context(), nick=None)
    person.champion("아리").click()
    person.id("nick-dialog").get_by_role("button", name="취소").click()
    expect(person.id("ban-count")).to_have_text("0명")
    expect(person.champion("아리")).to_have_attribute("aria-pressed", "false")
