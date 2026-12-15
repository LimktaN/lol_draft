"""공통 준비: 로컬 서버, 외부 요청 차단, PC/모바일 화면 크기."""
import functools
import json
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest
from draft_page import DraftPage

ROOT = Path(__file__).resolve().parent.parent
SCREENS = {
    "pc": {"viewport": {"width": 1360, "height": 900}},
    "mobile": {"viewport": {"width": 375, "height": 812}, "has_touch": True, "is_mobile": True},
}
# 챔피언 데이터는 패치마다 바뀌므로 고정된 목록으로 대신한다.
CHAMPIONS = {"Ahri": "아리", "Aatrox": "아트록스", "LeeSin": "리 신", "Garen": "가렌", "KaiSa": "카이사"}
PIXEL = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


@pytest.fixture(scope="session")
def server_url():
    handler = functools.partial(QuietHandler, directory=str(ROOT))
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}"
    server.shutdown()


@pytest.fixture(params=list(SCREENS))
def screen_size(request):
    return request.param


@pytest.fixture
def make_context(new_context, server_url):
    """외부 요청을 막은 브라우저 환경. 실제 Firebase에는 접속하지 않는다."""
    blocked = []

    def handle(route):
        url = route.request.url
        if url.startswith(server_url):
            route.continue_()
        elif url.endswith("/api/versions.json"):
            route.fulfill(json=["1.0.0"])
        elif url.endswith("/champion.json"):
            data = {k: {"id": k, "name": v, "image": {"full": f"{k}.png"}} for k, v in CHAMPIONS.items()}
            route.fulfill(body=json.dumps({"data": data}), content_type="application/json")
        elif "/img/champion/" in url:
            route.fulfill(body=PIXEL, content_type="image/svg+xml")
        else:
            blocked.append(url)
            route.abort()

    def make(size="pc"):
        context = new_context(**SCREENS[size])
        context.route("**/*", handle)
        return context

    yield make
    assert not blocked, f"테스트 중 예상하지 못한 외부 요청: {blocked}"


@pytest.fixture
def open_draft(server_url):
    """참가자 한 명의 창을 연다. 같은 context의 창끼리는 데이터가 공유된다."""
    errors = []

    def open_(context, nick="테스터"):
        page = context.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        if nick:
            page.add_init_script(f"sessionStorage.setItem('lol-draft-nick', {json.dumps(nick)})")
        page.goto(f"{server_url}/?backend=local")
        draft = DraftPage(page)
        draft.wait_ready()
        return draft

    yield open_
    assert not errors, f"화면에서 스크립트 오류 발생: {errors}"


@pytest.fixture
def draft(make_context, open_draft, screen_size):
    """PC와 모바일 크기에서 각각 실행되는 기본 화면."""
    return open_draft(make_context(screen_size))
