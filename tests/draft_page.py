"""화면 조작을 모아둔 페이지 객체. 화면이 바뀌면 이 파일만 고치면 된다."""
from playwright.sync_api import Page, expect

NAMES = ["철수", "영희", "민수", "지훈", "서연", "하늘", "도윤", "유진", "수아", "Hide on bush"]
POSITIONS = ["탑", "정글", "미드", "바텀", "서포터"]


class DraftPage:
    def __init__(self, page: Page):
        self.page = page
        self.message = self.id("message")
        self.players_message = self.id("players-message")
        self.feed = self.id("feed")
        self.banned = self.id("banned")
        self.swap = self.id("swap")

    def id(self, name):
        return self.page.get_by_test_id(name)

    def wait_ready(self):
        expect(self.id("connection")).to_have_text("테스트 모드")
        expect(self.id("champs").locator("button").first).to_be_visible()

    # 참가자
    def distribute(self, names=NAMES):
        self.id("bulk-names").fill(", ".join(names))
        self.id("distribute").click()

    def fill_players(self):
        self.distribute()
        expect(self.id("player-count")).to_have_text("10/10명")

    def lock_position(self, index, position):
        self.id(f"posLock-{index}").select_option(label=f"{position} 고정")

    def lock_team(self, index, team):
        self.id(f"teamLock-{index}").select_option(label=f"{team} 고정")

    # 대진
    def seats(self, team):
        return self.id(f"team-{team}").locator("li")

    def names(self, team):
        return self.seats(team).locator(".name").all_inner_texts()

    def positions(self, team):
        return self.seats(team).locator(".pos").all_inner_texts()

    def board(self):
        return {t: list(zip(self.positions(t), self.names(t))) for t in "AB"}

    def draw_teams(self):
        self.id("draw-teams").click()
        expect(self.message).to_contain_text("팀을 추첨했습니다")

    def draw_positions(self):
        self.id("draw-pos-all").click()
        expect(self.message).to_have_text("양 팀 포지션을 추첨했습니다.")

    def draw_all(self):
        self.fill_players()
        self.draw_teams()
        self.draw_positions()

    def seat_button(self, team, row):
        return self.seats(team).nth(row).locator("button")

    # 챔피언, 채팅, 초기화
    def champion(self, name):
        return self.id("champs").get_by_role("button", name=name, exact=True)

    def chat(self, text):
        self.id("chat-input").fill(text)
        self.id("chat-send").click()

    def reset(self, name):
        self.id(f"reset-{name}").click()
        self.id("confirm-ok").click()
