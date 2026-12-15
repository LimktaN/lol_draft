"""화면 기능. 모든 테스트가 PC와 모바일 크기에서 각각 실행된다."""
import pytest
from draft_page import NAMES, POSITIONS
from playwright.sync_api import expect


def test_full_flow(draft):
    draft.draw_all()
    assert sorted(draft.names("A") + draft.names("B")) == sorted(NAMES)
    assert draft.positions("A") == draft.positions("B") == POSITIONS


@pytest.mark.parametrize("text, message", [
    (" , ", "분배할 이름을 입력해 주세요."),
    (",".join("abcdefghijk"), "지금은 11개입니다."),
    ("철수, 철수", "이름이 중복되었습니다: 철수"),
    ("가나다라마바사아자차카타파", "12자까지"),
], ids=["빈값", "11명", "중복", "13자"])
def test_distribute_rejects_bad_names(draft, text, message):
    draft.id("bulk-names").fill(text)
    draft.id("distribute").click()
    expect(draft.players_message).to_contain_text(message)
    expect(draft.id("player-count")).to_have_text("0/10명")


def test_distribute_splits_by_newline_and_keeps_locks(draft):
    draft.fill_players()
    draft.lock_position(0, "미드")
    expect(draft.players_message).to_contain_text("다음 추첨부터")
    draft.id("bulk-names").fill("새사람\n철수")
    draft.id("distribute").click()
    expect(draft.id("player-count")).to_have_text("2/10명")
    expect(draft.id("name-1")).to_have_value("철수")
    expect(draft.id("posLock-1")).to_have_value("MID")
    expect(draft.id("posLock-0")).to_have_value("")


def test_draw_is_blocked_until_ten_players(draft):
    draft.distribute(NAMES[:9])
    expect(draft.id("player-count")).to_have_text("9/10명")
    draft.id("draw-teams").click()
    expect(draft.message).to_contain_text("지금은 9명입니다.")
    expect(draft.id("team-A")).to_contain_text("추첨 전")


def test_locks_apply_to_draw(draft):
    draft.fill_players()
    draft.lock_team(0, "2팀")
    expect(draft.feed).to_contain_text("철수: 2팀 고정")
    draft.lock_position(0, "정글")
    expect(draft.feed).to_contain_text("철수: 정글 고정")
    draft.draw_teams()
    draft.draw_positions()
    assert ("정글", "철수") in draft.board()["B"]


def test_same_position_lock_in_one_team_is_rejected(draft):
    draft.fill_players()
    draft.draw_teams()
    first, second = [NAMES.index(n) for n in draft.names("A")[:2]]
    draft.lock_position(first, "탑")
    expect(draft.id(f"posLock-{first}")).to_have_class("on")
    draft.lock_position(second, "탑")
    expect(draft.players_message).to_contain_text("2명 이상 고정할 수 없습니다")
    expect(draft.id(f"posLock-{second}")).to_have_value("")


def test_swap_two_players(draft):
    draft.draw_all()
    before = draft.board()
    draft.seat_button("A", 0).click()
    draft.seat_button("B", 4).click()
    expect(draft.message).to_contain_text("자리를 맞바꿨습니다")
    after = draft.board()
    assert after["A"][0] == ("탑", before["B"][4][1])
    assert after["B"][4] == ("서포터", before["A"][0][1])


def test_replace_with_new_player(draft):
    draft.draw_all()
    old, existing = draft.names("A")[:2]
    draft.seat_button("A", 0).click()
    draft.id("swap-name").fill(existing)
    draft.page.get_by_role("button", name="새 인원으로 교체").click()
    expect(draft.message).to_contain_text("이미 있는 이름입니다")
    draft.id("swap-name").fill("새인원")
    draft.page.get_by_role("button", name="새 인원으로 교체").click()
    expect(draft.swap).to_be_hidden()
    assert draft.board()["A"][0] == ("탑", "새인원")
    assert old not in draft.names("A") + draft.names("B")


@pytest.mark.parametrize("query, expected", [
    ("아", ["아리", "아트록스"]), ("ㅇㄹ", ["아리"]), ("리신", ["리 신"]), ("ahri", ["아리"]), ("없는챔피언", []),
], ids=["한글", "초성", "띄어쓰기무시", "영문", "결과없음"])
def test_champion_search(draft, query, expected):
    draft.id("champ-search").fill(query)
    if not expected:
        expect(draft.page.get_by_text("검색 결과가 없습니다.")).to_be_visible()
    expect(draft.id("champs").locator("button")).to_have_text(expected)


def test_ban_and_unban_champion(draft):
    draft.champion("아리").click()
    draft.champion("가렌").click()
    expect(draft.banned.locator("li")).to_have_count(2)
    expect(draft.champion("아리")).to_have_attribute("aria-pressed", "true")
    draft.banned.get_by_role("button", name="아리 해제").click()
    expect(draft.banned.locator("li")).to_have_count(1)
    expect(draft.champion("아리")).to_have_attribute("aria-pressed", "false")


def test_chat_shows_html_as_text(draft):
    text = "<img src=x onerror=alert(1)> 안녕"
    draft.chat(text)
    expect(draft.feed.locator("li.chat .text")).to_have_text(text)
    expect(draft.feed.locator("img")).to_have_count(0)
    expect(draft.id("chat-input")).to_have_value("")
    expect(draft.id("chat-input")).to_have_attribute("maxlength", "200")


def test_chat_loads_older_messages_on_request(draft):
    draft.page.evaluate("""async () => {
        const s = await import('/js/store.js');
        for (let i = 0; i < 105; i++) await s.addChat('영희', '메시지 ' + i);
    }""")
    chats = draft.feed.locator("li.chat")
    expect(chats).to_have_count(100)
    draft.id("chat-more").click()
    expect(chats).to_have_count(105)
    expect(draft.id("chat-more")).to_be_hidden()


# 초기화별로 남아야 하는 것: (이름 수, 팀, 포지션, 고정, 사용 불가 챔피언, 채팅)
@pytest.mark.parametrize("name, remains", [
    ("positions", ("10/10명", True, False, True, 1, 1)),
    ("teams", ("10/10명", False, False, True, 1, 1)),
    ("players", ("0/10명", False, False, False, 1, 1)),
    ("banned", ("10/10명", True, True, True, 0, 1)),
    ("chat", ("10/10명", True, True, True, 1, 0)),
    ("all", ("0/10명", False, False, False, 0, 1)),
])
def test_reset_clears_only_its_scope(draft, name, remains):
    count, team, pos, lock, banned, chat = remains
    draft.fill_players()
    draft.lock_position(0, "탑")
    expect(draft.feed).to_contain_text("철수: 탑 고정")
    draft.draw_teams()
    draft.draw_positions()
    draft.champion("아리").click()
    draft.chat("안녕")
    expect(draft.feed.locator("li.chat")).to_have_count(1)

    draft.reset(name)
    expect(draft.feed).to_contain_text("초기화했습니다")
    expect(draft.id("player-count")).to_have_text(count)
    expect(draft.id("team-A").locator("li.empty")).to_have_count(0 if team else 5)
    expect(draft.id("team-A").locator(".pos svg")).to_have_count(5 if pos else 0)
    expect(draft.id("posLock-0")).to_have_value("TOP" if lock else "")
    expect(draft.banned.locator("li")).to_have_count(banned)
    expect(draft.feed.locator("li.chat")).to_have_count(chat)


def test_chat_reset_also_clears_logs(draft):
    draft.fill_players()
    draft.chat("안녕")
    expect(draft.feed.locator("li")).to_have_count(2)
    draft.reset("chat")
    expect(draft.feed.locator("li")).to_have_count(1)
    expect(draft.feed).to_contain_text("채팅을 초기화했습니다.")


def test_reset_can_be_cancelled(draft):
    draft.fill_players()
    draft.id("reset-all").click()
    draft.id("confirm").get_by_role("button", name="취소").click()
    expect(draft.id("confirm")).to_be_hidden()
    expect(draft.id("player-count")).to_have_text("10/10명")


def test_data_remains_after_reload(draft):
    draft.draw_all()
    before = draft.board()
    draft.page.reload()
    draft.wait_ready()
    assert draft.board() == before


def test_layout_has_no_horizontal_scroll(draft):
    draft.distribute(["가나다라마바사아자차카타"] + NAMES[1:])
    expect(draft.id("player-count")).to_have_text("10/10명")
    draft.draw_teams()
    draft.draw_positions()
    assert draft.page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")


def test_riot_notice_is_visible(draft):
    expect(draft.page.locator("footer")).to_contain_text("라이엇 게임즈가 보증하거나 후원하지 않습니다")


def test_steps_show_what_to_press_next(draft):
    steps = [draft.id(name) for name in ("step-players", "draw-teams", "draw-pos-all")]

    def expect_progress(done):
        for i, step in enumerate(steps):
            expect(step).to_have_class("done" if i < done else "next" if i == done else "")

    expect_progress(0)
    steps[0].click()
    expect(draft.id("bulk-names")).to_be_focused()
    draft.fill_players()
    expect_progress(1)
    draft.draw_teams()
    expect_progress(2)
    draft.draw_positions()
    expect_progress(3)
    draft.reset("teams")
    expect_progress(1)


def test_swap_buttons_are_shown_only_for_other_team(draft):
    draft.draw_all()
    draft.seat_button("A", 1).click()
    expect(draft.id("team-A").locator("button")).to_have_text(["선택됨"])
    expect(draft.id("team-B").locator("button")).to_have_text(["맞교환"] * 5)
    draft.seat_button("A", 1).click()
    expect(draft.id("team-A").locator("button")).to_have_text(["교체"] * 5)


def test_action_buttons_look_like_buttons(draft):
    """테두리가 배경과 구분되지 않으면 글자처럼 보이므로 색이 있는지 확인한다."""
    draft.draw_all()
    buttons = draft.page.locator("[id^='reset-'], .seat-button, #nick-change, [data-testid='distribute']")
    expect(buttons).to_have_count(18)
    for style in buttons.evaluate_all(
        "els => els.map(e => { const s = getComputedStyle(e); return [s.borderTopColor, s.borderTopWidth]; })"
    ):
        assert style[0] != "rgba(0, 0, 0, 0)" and style[1] == "1px", style


def test_chat_is_last_on_mobile_and_beside_board_on_pc(draft, screen_size):
    box = lambda name: draft.page.locator(f".{name}-section").bounding_box()
    chat, board, ban = box("chat"), box("board"), box("ban")
    if screen_size == "mobile":
        assert chat["y"] >= ban["y"] + ban["height"]
    else:
        assert chat["x"] >= board["x"] + board["width"] and abs(chat["y"] - board["y"]) < 5


def test_draw_buttons_change_to_redraw_after_drawing(draft):
    def expect_labels(team, all_positions, a, b):
        for name, text in {
            "draw-teams": f"팀 {team}", "draw-pos-all": f"전체 포지션 {all_positions}",
            "draw-pos-A": f"1팀 포지션 {a}", "draw-pos-B": f"2팀 포지션 {b}",
        }.items():
            target = draft.id(name)
            expect(target.locator(".label") if target.locator(".label").count() else target).to_have_text(text)

    first, again = "추첨하기", "재추첨하기"
    expect(draft.id("step-players").locator(".label")).to_have_text("참가자 입력하기")
    expect_labels(first, first, first, first)
    draft.fill_players()
    draft.draw_teams()
    expect_labels(again, first, first, first)
    draft.id("draw-pos-A").click()
    expect_labels(again, first, again, first)
    draft.id("draw-pos-B").click()
    expect_labels(again, again, again, again)
    draft.draw_teams()  # 팀을 다시 뽑으면 포지션은 처음부터 정한다
    expect_labels(again, first, first, first)


def test_finished_step_shows_check_emoji(draft):
    number = draft.id("step-players").locator(".num")
    mark = "e => getComputedStyle(e, '::before').content"
    assert number.evaluate(mark) == "none"
    draft.fill_players()
    expect(draft.id("step-players")).to_have_class("done")
    assert number.evaluate(mark) == '"✅"'
