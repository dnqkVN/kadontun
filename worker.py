#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Worker chạy vòng lặp nhiệm vụ PR.SOCIAL -> Instagram bằng Playwright.

Mỗi acc = 1 cặp browser context:
  - ctx PR.SOCIAL (dùng session sessions/<acc>_pr.json)
  - ctx Instagram  (dùng session sessions/<acc>_ig.json)

Vòng lặp 1 nhiệm vụ:
  1. Lọc loại nhiệm vụ (follow / like / comment)
  2. Chọn task ngon nhất trong list -> bấm thẻ -> bấm "Bắt đầu"
  3. Lấy link Instagram
  4. Mở link trong context IG -> cuộn như người thật -> bấm Follow/Like/Comment
  5. Quay lại PR.SOCIAL -> "Kiểm tra" -> chờ xác nhận
  6. "Nhiệm vụ tiếp theo" -> nghỉ 2-6s -> lặp lại
"""

import asyncio
import base64
import json
import os
import random
import threading
import time
import traceback
from collections import deque
from datetime import datetime
from pathlib import Path

from playwright.async_api import async_playwright

BASE_DIR = Path(__file__).resolve().parent
SESSIONS_DIR = BASE_DIR / "sessions"
ENGINES_DIR = BASE_DIR / "engines"

PR_TASKS_URL = "https://pr.social/tasks?net=instagram"
PR_LOGIN_URL = "https://pr.social/login"
IG_LOGIN_URL = "https://www.instagram.com/accounts/login/"

PR_ENGINE = (ENGINES_DIR / "pr_dom_engine.js").read_text(encoding="utf-8")
IG_ENGINE = (ENGINES_DIR / "ig_dom_engine.js").read_text(encoding="utf-8")

UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

HIDE_WEBDRIVER = """
Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
window.chrome = window.chrome || { runtime: {} };
"""


# ─────────────────────────────── Trạng thái ────────────────────────────────

class AccountStatus:
    __slots__ = ("id", "state", "done", "failed", "last", "note", "started_at", "updated_at")

    def __init__(self, acc_id):
        self.id = acc_id
        self.state = "idle"          # idle | running | sleeping | session_dead | no_session | error | done
        self.done = 0
        self.failed = 0
        self.last = ""
        self.note = ""
        self.started_at = 0.0
        self.updated_at = time.time()

    def to_dict(self):
        return {
            "id": self.id,
            "state": self.state,
            "done": self.done,
            "failed": self.failed,
            "last": self.last,
            "note": self.note,
        }


class Controller:
    """Quản lý thread chạy worker + trạng thái cho bot Telegram."""

    def __init__(self, config, notify=None):
        self.config = config
        self.notify = notify or (lambda text: None)
        self.stop_event = threading.Event()
        self.thread = None
        self.status = {}
        self.logs = deque(maxlen=300)
        self.started_at = 0.0
        self._notified = set()

    # --- log ---
    def log(self, msg):
        line = f"{datetime.now().strftime('%H:%M:%S')} {msg}"
        self.logs.append(line)
        print(line, flush=True)

    def notify_once(self, key, text):
        if key in self._notified:
            return
        self._notified.add(key)
        try:
            self.notify(text)
        except Exception:
            pass

    # --- điều khiển ---
    def running(self):
        return self.thread is not None and self.thread.is_alive()

    def start(self):
        if self.running():
            return False
        self.stop_event.clear()
        self.started_at = time.time()
        self._notified = set()
        self.status = {
            a["id"]: AccountStatus(a["id"]) for a in self.config.get("accounts", [])
        }
        self.thread = threading.Thread(target=self._thread_main, daemon=True)
        self.thread.start()
        return True

    def stop(self):
        self.stop_event.set()

    def _thread_main(self):
        try:
            asyncio.run(run_all(self))
        except Exception:
            self.log("worker crash: " + traceback.format_exc()[-500:])


def load_config():
    path = BASE_DIR / "config.json"
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


# ─────────────────────────────── Tiện ích ────────────────────────────────

def ensure_session(acc_id, kind):
    """Trả về Path session; nếu chưa có file thì giải base64 từ env (GitHub Secrets)."""
    path = SESSIONS_DIR / f"{acc_id}_{kind}.json"
    if path.exists() and path.stat().st_size > 20:
        return path
    key = "SESSION_" + acc_id.upper().replace("-", "_").replace(".", "_") + "_" + kind.upper()
    raw = (os.environ.get(key) or "").strip()
    if raw:
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(base64.b64decode(raw))
            return path
        except Exception:
            return None
    return None


def normalize_allowed(allowed):
    allowed = allowed or {}
    return {
        "follow": bool(allowed.get("follow", True)),
        "like": bool(allowed.get("like", True)),
        "comment": bool(allowed.get("comment", False)),
    }


async def _sleep(stop_event, seconds):
    """Ngủ có thể ngắt bằng stop_event."""
    end = time.time() + max(0.0, float(seconds))
    while time.time() < end and not stop_event.is_set():
        await asyncio.sleep(min(0.5, max(0.0, end - time.time())))


async def _close_later(page, delay=1.5):
    """Đóng tab popup (PR.SOCIAL mở link target=_blank)."""
    try:
        await asyncio.sleep(delay)
        await page.close()
    except Exception:
        pass


async def human_scroll(page, rounds=None):
    """Cuộn lên/xuống kiểu người thật."""
    rounds = rounds or random.randint(2, 4)
    for _ in range(rounds):
        try:
            await page.mouse.wheel(0, random.randint(250, 700))
        except Exception:
            pass
        await page.wait_for_timeout(random.randint(350, 900))
    try:
        await page.mouse.wheel(0, -random.randint(100, 300))
    except Exception:
        pass
    await page.wait_for_timeout(random.randint(400, 900))


async def is_pr_login(page):
    try:
        return await page.evaluate(
            "!!document.querySelector('input[type=password]') || location.pathname.startsWith('/login')"
        )
    except Exception:
        return False


async def is_ig_login(page):
    try:
        url = page.url or ""
        if "/accounts/login" in url or "/challenge" in url or "/checkpoint" in url:
            return True
        return await page.evaluate("!!document.querySelector('input[name=\"password\"]')")
    except Exception:
        return False


# ─────────────────────────────── Vòng lặp chính ────────────────────────────────

async def run_all(ctrl):
    accounts = [a for a in ctrl.config.get("accounts", []) if a.get("enabled", True)]
    if not accounts:
        ctrl.log("config.json không có acc nào được bật")
        return
    limit = int(ctrl.config.get("max_concurrent", 3) or 3)
    sem = asyncio.Semaphore(max(1, limit))

    async def one(acc):
        async with sem:
            await run_account(ctrl, acc)

    await asyncio.gather(*[one(a) for a in accounts], return_exceptions=True)


async def run_account(ctrl, acc):
    acc_id = acc["id"]
    st = ctrl.status.setdefault(acc_id, AccountStatus(acc_id))
    st.state = "running"
    st.started_at = time.time()

    pr_path = ensure_session(acc_id, "pr")
    ig_path = ensure_session(acc_id, "ig")
    if not pr_path or not ig_path:
        st.state = "no_session"
        st.note = "Thiếu session — chạy login.py rồi thêm secret"
        ctrl.log(f"[{acc_id}] thiếu session (pr={bool(pr_path)} ig={bool(ig_path)})")
        ctrl.notify_once(
            f"nosession:{acc_id}",
            f"⚠️ <b>{acc_id}</b>: thiếu session PR.SOCIAL/Instagram — chạy login.py rồi thêm secret.",
        )
        return

    settings = ctrl.config.get("settings", {})
    min_delay = float(settings.get("min_delay_sec", 2))
    max_delay = float(settings.get("max_delay_sec", 6))
    break_every = int(settings.get("break_every_tasks", 12))
    break_min = float(settings.get("break_min_sec", 60))
    break_max = float(settings.get("break_max_sec", 180))
    max_runtime = float(settings.get("max_runtime_minutes", 300)) * 60

    session_dead = False

    async with async_playwright() as pw:
        browser = await pw.chromium.launch(
            headless=True,
            args=[
                "--no-sandbox",
                "--disable-dev-shm-usage",
                "--disable-blink-features=AutomationControlled",
            ],
        )
        pr_ctx = None
        ig_ctx = None
        try:
            ctx_args = dict(
                viewport={"width": 1280, "height": 900},
                locale="vi-VN",
                timezone_id="Asia/Ho_Chi_Minh",
                user_agent=UA,
            )
            pr_ctx = await browser.new_context(storage_state=str(pr_path), **ctx_args)
            ig_ctx = await browser.new_context(storage_state=str(ig_path), **ctx_args)
            await pr_ctx.add_init_script(HIDE_WEBDRIVER)
            await ig_ctx.add_init_script(HIDE_WEBDRIVER)

            pr = await pr_ctx.new_page()
            await pr.add_init_script(PR_ENGINE)
            ig = await ig_ctx.new_page()
            await ig.add_init_script(IG_ENGINE)

            # PR.SOCIAL hay mở link IG ở tab mới (target=_blank) -> đóng tab đó lại
            pr_ctx.on("page", lambda p: asyncio.create_task(_close_later(p)))

            await pr.goto(PR_TASKS_URL, wait_until="domcontentloaded", timeout=90000)
            await pr.wait_for_timeout(3000)

            if await is_pr_login(pr):
                st.state = "session_dead"
                st.note = "PR.SOCIAL hết session — chạy lại login.py"
                session_dead = True
                ctrl.log(f"[{acc_id}] PR.SOCIAL chưa đăng nhập")
                ctrl.notify_once(
                    f"deadpr:{acc_id}",
                    f"🔴 <b>{acc_id}</b>: session PR.SOCIAL hết hạn — chạy lại login.py.",
                )
                return

            ctrl.log(f"[{acc_id}] bắt đầu chạy")
            st.last = "đang chạy"
            cycle = 0

            while not ctrl.stop_event.is_set():
                if time.time() - ctrl.started_at > max_runtime:
                    ctrl.log(f"[{acc_id}] hết thời gian phiên chạy")
                    break

                try:
                    outcome = await do_one(ctrl, st, pr, ig, acc_id)
                except Exception:
                    ctrl.log(f"[{acc_id}] lỗi vòng lặp: " + traceback.format_exc()[-300:])
                    outcome = "retry"

                cycle += 1
                st.updated_at = time.time()

                if outcome == "ok":
                    st.done += 1
                    st.last = "ok"
                    ctrl.log(f"[{acc_id}] ✅ xong task (tổng {st.done}, lỗi {st.failed})")
                elif outcome == "failed":
                    st.failed += 1
                    st.last = "failed"
                elif outcome == "session_dead":
                    st.state = "session_dead"
                    st.note = "session hết hạn — chạy lại login.py"
                    session_dead = True
                    ctrl.notify_once(
                        f"dead:{acc_id}",
                        f"🔴 <b>{acc_id}</b>: session hết hạn — chạy lại login.py.",
                    )
                    break
                elif outcome == "no_task":
                    st.last = "no_task"

                if break_every > 0 and cycle % break_every == 0:
                    st.state = "sleeping"
                    sleep_for = random.uniform(break_min, break_max)
                    ctrl.log(f"[{acc_id}] nghỉ {int(sleep_for)}s")
                    await _sleep(ctrl.stop_event, sleep_for)
                    st.state = "running"

                await _sleep(ctrl.stop_event, random.uniform(min_delay, max_delay))

            ctrl.log(f"[{acc_id}] dừng")

        except Exception:
            st.state = "error"
            st.note = "lỗi worker"
            ctrl.log(f"[{acc_id}] crash: " + traceback.format_exc()[-400:])
        finally:
            try:
                if not session_dead and pr_ctx is not None and ig_ctx is not None:
                    await pr_ctx.storage_state(path=str(pr_path))
                    await ig_ctx.storage_state(path=str(ig_path))
            except Exception:
                pass
            try:
                await browser.close()
            except Exception:
                pass
            if st.state == "running":
                st.state = "idle"


async def do_one(ctrl, st, pr, ig, acc_id):
    """Làm 1 nhiệm vụ. Trả về: ok | failed | retry | no_task | session_dead | skipped."""
    allowed = normalize_allowed(ctrl.config.get("allowed"))
    allowed_js = json.dumps(allowed)

    # ── 0. Đang có panel nhiệm vụ dở không?
    try:
        snap = await pr.evaluate("inspectActivePanel()") or {}
    except Exception:
        snap = {}

    if not snap.get("hasActiveTask"):
        try:
            fin = await pr.evaluate("isCheckFinished()")
        except Exception:
            fin = None
        if fin == "confirmed":
            try:
                await pr.evaluate("dismissDonePanel()")
            except Exception:
                pass
            await pr.wait_for_timeout(1500)
            try:
                snap = await pr.evaluate("inspectActivePanel()") or {}
            except Exception:
                snap = {}

    # ── 1. Chưa có task -> lọc + chọn task trong list
    if not snap.get("hasActiveTask"):
        if "/tasks" not in (pr.url or ""):
            try:
                await pr.goto(PR_TASKS_URL, wait_until="domcontentloaded", timeout=90000)
            except Exception:
                return "retry"
            await pr.wait_for_timeout(2500)

        try:
            await pr.evaluate("clearCapturedPrUrl()")
            await pr.evaluate(f"applyFilter(false, {allowed_js}, 0, false)")
            await pr.wait_for_timeout(500)
            sel = await pr.evaluate(
                f"selectBestTaskInList(false, 0, {allowed_js}, {{}})"
            ) or {}
        except Exception as e:
            ctrl.log(f"[{acc_id}] lỗi lọc/select: {e}")
            return "retry"

        sel_status = sel.get("status")

        if sel_status == "has_in_progress":
            try:
                await pr.evaluate("checkAndOpenExistingTask()")
            except Exception:
                pass
            await pr.wait_for_timeout(1500)
            snap = await pr.evaluate("inspectActivePanel()") or {}

        elif sel_status == "selected":
            try:
                started = await pr.evaluate(
                    f"startSelectedPanelTask(false, 0, {allowed_js}, null)"
                ) or {}
            except Exception as e:
                started = {"status": "error", "message": str(e)}
            s2 = started.get("status")

            if s2 == "has_in_progress":
                try:
                    await pr.evaluate("checkAndOpenExistingTask()")
                except Exception:
                    pass
                await pr.wait_for_timeout(1500)
            elif s2 != "clicked":
                ctrl.log(f"[{acc_id}] không start được task ({s2})")
                await _sleep(ctrl.stop_event, random.uniform(3, 7))
                return "retry"

            await pr.wait_for_timeout(1200)
            snap = await pr.evaluate("inspectActivePanel()") or {}

        else:
            if sel_status == "fallback" and sel.get("debug") == "chua_dang_nhap_pr":
                return "session_dead"
            ctrl.log(f"[{acc_id}] không có task ({sel_status})")
            await _sleep(ctrl.stop_event, random.uniform(8, 15))
            try:
                await pr.reload(wait_until="domcontentloaded", timeout=90000)
            except Exception:
                pass
            await pr.wait_for_timeout(2500)
            return "no_task"

    if not snap.get("hasActiveTask"):
        return "retry"

    # ── 2. Thông tin task
    task_type = (snap.get("taskType") or "follow").lower()
    link = (snap.get("igLink") or "").strip()
    needs_proof = bool(snap.get("needsProof"))

    if not allowed.get(task_type, False):
        ctrl.log(f"[{acc_id}] bỏ qua loại task {task_type}")
        try:
            await pr.evaluate("cancelCurrentTask()")
        except Exception:
            pass
        await pr.wait_for_timeout(1200)
        return "skipped"

    # link có thể chưa render kịp sau khi bấm "Bắt đầu" -> thử lại vài lần
    for _attempt in range(4):
        if link and link != "pr_open_btn":
            break
        if link == "pr_open_btn":
            try:
                await pr.evaluate("clickPrOpenActionButton()")
            except Exception:
                pass
            await pr.wait_for_timeout(1200)
        else:
            await pr.wait_for_timeout(1200)

        try:
            snap2 = await pr.evaluate("inspectActivePanel()") or {}
            link = (snap2.get("igLink") or "").strip()
        except Exception:
            link = ""

        if not link or link == "pr_open_btn":
            try:
                link = (await pr.evaluate("getInstagramLink()") or "").strip()
            except Exception:
                pass

        if link == "pr_open_btn":
            try:
                link = (await pr.evaluate("window.__prLastOpenedUrl || ''") or "").strip()
            except Exception:
                link = ""

        if link == "pr_open_btn":
            link = ""

    if not link:
        ctrl.log(f"[{acc_id}] không có link IG → hủy task")
        try:
            await pr.evaluate("cancelCurrentTask()")
        except Exception:
            pass
        await pr.wait_for_timeout(1200)
        return "retry"

    ctrl.log(f"[{acc_id}] task {task_type} → {link}")

    # ── 3. Mở Instagram và làm hành động
    try:
        await ig.goto(link, wait_until="domcontentloaded", timeout=60000)
    except Exception as e:
        ctrl.log(f"[{acc_id}] mở IG lỗi: {e}")
        return "retry"

    await ig.wait_for_timeout(random.randint(1500, 3000))

    if await is_ig_login(ig):
        st.state = "session_dead"
        st.note = "IG hết session — chạy lại login.py"
        return "session_dead"

    await human_scroll(ig)
    await ig.wait_for_timeout(random.randint(600, 1500))

    res = "skip"
    if task_type == "follow":
        for _ in range(14):
            try:
                ready = await ig.evaluate("checkIgProfileReady('follow')")
            except Exception:
                ready = None
            if ready in ("ready", "limit"):
                break
            await ig.wait_for_timeout(600)
        try:
            res = await ig.evaluate("clickFollowButton()")
        except Exception as e:
            res = "error:" + str(e)

    elif task_type == "like":
        for _ in range(10):
            try:
                ready = await ig.evaluate("checkIgProfileReady('like')")
            except Exception:
                ready = None
            if ready == "ready":
                break
            await ig.wait_for_timeout(600)
        try:
            res = await ig.evaluate("clickLikeButton()")
        except Exception as e:
            res = "error:" + str(e)

    elif task_type == "comment":
        try:
            cmt = await pr.evaluate("getCommentTemplateText()")
        except Exception:
            cmt = None
        if not cmt:
            ctrl.log(f"[{acc_id}] không lấy được nội dung comment")
            try:
                await pr.evaluate("cancelCurrentTask()")
            except Exception:
                pass
            await pr.wait_for_timeout(1000)
            return "retry"
        try:
            out = await ig.evaluate("(t) => submitComment(t, '')", cmt)
            res = (out or {}).get("status", "comment_error")
        except Exception as e:
            res = "error:" + str(e)

    if isinstance(res, str) and res.startswith("error:"):
        ctrl.log(f"[{acc_id}] IG lỗi: {res}")
        return "failed"

    if res == "rate_limited":
        ctrl.log(f"[{acc_id}] IG đang rate-limit — nghỉ lâu")
        try:
            await pr.evaluate("cancelCurrentTask()")
        except Exception:
            pass
        await _sleep(ctrl.stop_event, random.uniform(120, 300))
        return "failed"

    ctrl.log(f"[{acc_id}] IG kết quả: {res}")

    # ── 4. Nếu cần ảnh chụp bằng chứng -> upload
    if needs_proof:
        try:
            shot = await ig.screenshot(type="jpeg", quality=55)
            data_url = "data:image/jpeg;base64," + base64.b64encode(shot).decode()
            await pr.evaluate("(d) => uploadScreenshotToPrSocial(d)", data_url)
            await pr.wait_for_timeout(1000)
            await pr.evaluate("waitForProofSubmitButton(20000)")
        except Exception as e:
            ctrl.log(f"[{acc_id}] lỗi gửi ảnh chụp: {e}")

    # ── 5. Quay lại PR.SOCIAL bấm kiểm tra
    try:
        await pr.evaluate("clickCheckMyFollow()")
    except Exception:
        pass

    confirmed = False
    deadline = time.time() + 35
    while time.time() < deadline and not ctrl.stop_event.is_set():
        await pr.wait_for_timeout(1000)
        try:
            fin = await pr.evaluate("isCheckFinished()")
            if fin in ("confirmed", "button_gone"):
                confirmed = True
                break
            rej = await pr.evaluate("isCheckRejected()")
            if rej:
                ctrl.log(f"[{acc_id}] bị từ chối: {rej}")
                break
        except Exception:
            pass

    try:
        await pr.evaluate("dismissDonePanel()")
    except Exception:
        pass
    await pr.wait_for_timeout(1000)
    try:
        await pr.evaluate("clearCapturedPrUrl()")
    except Exception:
        pass

    if confirmed:
        return "ok"

    try:
        await pr.evaluate("cancelCurrentTask()")
    except Exception:
        pass
    await pr.wait_for_timeout(1200)
    return "failed"
