#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Đăng nhập PR.SOCIAL + Instagram headless ngay trên GitHub Actions.
Dùng khi KHÔNG có máy tính: Actions → "Login (tao session)" → Run workflow.

Biến môi trường:
    ACC          acc1 / acc2 / acc3
    PR_USER      email / tài khoản PR.SOCIAL
    PR_PASS      mật khẩu PR.SOCIAL
    PR_CODE      (tuỳ chọn) mã 2FA của PR.SOCIAL (6 số trong Telegram / app)
    IG_USER      username Instagram
    IG_PASS      mật khẩu Instagram
    IG_CODE      (tuỳ chọn) mã 2FA / mã xác minh nếu Instagram hỏi

Kết quả: in ra 2 dòng base64 để dán vào GitHub Secrets
    SESSION_ACC1_PR=...
    SESSION_ACC1_IG=...
"""

import asyncio
import base64
import os
import sys
import time
from pathlib import Path

from playwright.async_api import async_playwright

BASE = Path(__file__).resolve().parent
SESSIONS = BASE / "sessions"
DEBUG = BASE / "debug"
SESSIONS.mkdir(exist_ok=True)
DEBUG.mkdir(exist_ok=True)

PR_LOGIN = "https://pr.social/login"
IG_HOME = "https://www.instagram.com/"
IG_LOGIN = "https://www.instagram.com/accounts/login/"

# Chỉ ẩn dấu hiệu automation; KHÔNG đổi UA (đổi UA lệch nền tảng dễ bị Cloudflare bắt).
STEALTH_JS = (
    "Object.defineProperty(navigator, 'webdriver', {get: () => undefined});"
    "Object.defineProperty(navigator, 'languages', {get: () => ['vi-VN','vi','en-US','en']});"
    "Object.defineProperty(navigator, 'plugins', {get: () => [1,2,3,4,5]});"
)


def log(msg):
    print(msg, flush=True)


async def wait_visible(page, selectors, timeout=10):
    """Chờ tới khi có 1 selector hiển thị, trả về locator hoặc None."""
    deadline = time.time() + timeout
    while time.time() < deadline:
        for sel in selectors:
            try:
                loc = page.locator(sel)
                cnt = await loc.count()
                for i in range(min(cnt, 6)):
                    el = loc.nth(i)
                    if await el.is_visible():
                        return el
            except Exception:
                continue
        await asyncio.sleep(0.4)
    return None


async def click_if_visible(page, selectors):
    for sel in selectors:
        try:
            loc = page.locator(sel).first
            if await loc.count() and await loc.is_visible():
                await loc.click(timeout=4000)
                return True
        except Exception:
            continue
    return False


async def fill_like_human(el, value):
    try:
        await el.click(timeout=5000)
    except Exception:
        pass
    await el.fill("")
    try:
        await el.type(value, delay=30)
    except Exception:
        await el.fill(value)


async def submit_form(page, texts=()):
    sels = ['input[type="submit"]', 'button[type="submit"]', "form button"]
    sels += ['button:has-text("%s")' % t for t in texts]
    if await click_if_visible(page, sels):
        return True
    try:
        await page.keyboard.press("Enter")
        return True
    except Exception:
        return False


async def dump(page, name):
    """Lưu ảnh + text trang để soi khi lỗi (đi vào artifact của run)."""
    try:
        base = DEBUG / name
        await page.screenshot(path=str(base) + ".png", full_page=False)
        try:
            html = await page.content()
            Path(str(base) + ".html").write_text(html[:200000], encoding="utf-8")
        except Exception:
            pass
        try:
            txt = await page.locator("body").inner_text(timeout=3000)
            Path(str(base) + ".txt").write_text(txt[:5000], encoding="utf-8")
            snippet = " ".join(txt.split())[:200]
            if snippet:
                log("    trang đang hiện: " + snippet)
        except Exception:
            pass
        log("    (đã lưu ảnh debug %s.png — nằm trong Artifacts của run)" % name)
    except Exception as e:
        log("    (không lưu được debug: %s)" % e)


# ----------------------------- PR.SOCIAL -----------------------------

async def is_pr_logged_in(page):
    try:
        u = page.url or ""
        if any(x in u for x in ("/login", "/signin", "/register", "/forgot-password")):
            return False
        if await page.locator('input[type="password"]').count():
            return False
        return bool(await page.evaluate(
            """async () => { try {
                   const r = await fetch('/api/auth/me', {credentials: 'same-origin'});
                   if (!r.ok) return false;
                   const d = await r.json();
                   return !!(d && d.user);
               } catch (e) { return false; } }"""
        ))
    except Exception:
        return False


async def pr_robot_state(page):
    """Trạng thái ô kiểm tra robot trên trang: '' | ask | wait | ok | fail | down"""
    try:
        return await page.evaluate(
            """() => {
                   const el = document.querySelector('.si-robot');
                   if (!el) return '';
                   const c = String(el.className || '');
                   if (c.includes('ask')) return 'ask';
                   if (c.includes('ok')) return 'ok';
                   if (c.includes('bad')) return 'fail';
                   return 'wait';
               }"""
        )
    except Exception:
        return ''


def turnstile_frame(page):
    for f in page.frames:
        if "challenges.cloudflare.com" in (f.url or ""):
            return f
    return None


async def click_turnstile_checkbox(page):
    """Tick ô xác minh của Cloudflare Turnstile (widget nằm trong shadow DOM)."""
    fr = turnstile_frame(page)
    if not fr:
        return False
    try:
        fe = await fr.frame_element()
        bb = await fe.bounding_box()
        if not bb or bb["width"] < 60 or bb["height"] < 20:
            return False
        await page.mouse.click(bb["x"] + 30, bb["y"] + bb["height"] / 2)
        return True
    except Exception:
        return False


def attach_pr_netlog(page):
    async def handle(resp):
        try:
            u = resp.url or ""
            if "/api/auth/" not in u:
                return
            body = ""
            try:
                if "robot-report" in u:
                    body = resp.request.post_data or ""
                else:
                    body = (await resp.text())[:400]
            except Exception:
                pass
            log("[PR·net] %s %s → %d %s" % (
                resp.request.method, u.split("pr.social")[-1][:46], resp.status,
                " ".join(body.split())[:240]))
        except Exception:
            pass
    page.on("response", lambda r: asyncio.create_task(handle(r)))


async def login_pr(page, user, pwd, code):
    log("[PR] Mở https://pr.social/login ...")
    await page.goto(PR_LOGIN, wait_until="domcontentloaded", timeout=90000)
    await asyncio.sleep(4)

    await click_if_visible(page, [
        'button:has-text("Chấp nhận")', 'button:has-text("Đồng ý")',
        'button:has-text("Accept")', 'button:has-text("Allow all")',
        "#onetrust-accept-btn-handler",
    ])

    if await is_pr_logged_in(page):
        log("[PR] ✅ Đã có phiên đăng nhập sẵn.")
        return True

    pw = await wait_visible(page, ['input[data-f="pass"]', 'input[type="password"]'], timeout=25)
    if not pw:
        await dump(page, "pr_khong_thay_o_mat_khau")
        log("[PR] ❌ Không thấy ô mật khẩu. URL: " + page.url)
        return False

    user_el = await wait_visible(page, [
        'input[data-f="email"]', 'input[type="email"]', 'input[name="email"]',
        'input[name="username"]', 'input[type="text"]',
    ], timeout=8)
    if not user_el:
        await dump(page, "pr_khong_thay_o_tai_khoan")
        log("[PR] ❌ Không thấy ô tài khoản.")
        return False

    await fill_like_human(user_el, user)
    await fill_like_human(pw, pwd)

    # Bấm "Đăng nhập" — trang sẽ tự hiện ô kiểm tra robot rồi tự gửi khi xong.
    clicked = await click_if_visible(page, [
        'button[data-go="si-in"]', 'button.si-in', 'button:has-text("Đăng nhập")',
        'button[type="submit"]',
    ])
    if not clicked:
        try:
            await pw.press("Enter")
            clicked = True
        except Exception:
            pass
    log("[PR] Đã bấm Đăng nhập — chờ Cloudflare xác minh...")

    last_tick = 0.0
    ticks = 0
    code_sent = False
    deadline = time.time() + 150
    while time.time() < deadline:
        await asyncio.sleep(1.5)

        if await is_pr_logged_in(page):
            log("[PR] ✅ Đăng nhập xong.")
            return True

        # --- 2FA: trang hỏi mã ---
        code_el = page.locator('input[data-f="code"]')
        if await code_el.count() and await code_el.first.is_visible():
            if not code:
                await dump(page, "pr_can_ma_2fa")
                log("[PR] ⚠️ Tài khoản PR.SOCIAL có bật 2FA — cần mã xác minh.")
                log("    → Chạy lại workflow và điền ô 'pr_code' (mã 6 số trong Telegram hoặc app PR.SOCIAL).")
                return False
            if not code_sent:
                await fill_like_human(code_el.first, code)
                await click_if_visible(page, ['button[data-go="si-code"]'])
                code_sent = True
                log("[PR] Đã gửi mã 2FA, chờ vào trang chính...")
                await asyncio.sleep(3)
            continue

        st = await pr_robot_state(page)
        now = time.time()

        if st == "ok":
            # trang tự gửi form, chờ vòng sau kiểm tra đăng nhập
            continue

        if st == "fail":
            # Cloudflare fail → bấm nút "Thử lại" để thử lại
            if now - last_tick > 5:
                if await click_if_visible(page, ['.si-robot.bad button[data-go="si-robot"]', 'button[data-go="si-robot"]']):
                    last_tick = now
                    log("[PR] Cloudflare chưa qua — đã bấm 'Thử lại'.")
            continue

        if st in ("ask", "wait", ""):
            if now - last_tick > 10:
                if await click_turnstile_checkbox(page):
                    ticks += 1
                    last_tick = now
                    log("[PR] Đã tick ô xác minh Cloudflare (lần %d)..." % ticks)
                elif st == "ask":
                    if await click_if_visible(page, ['button[data-go="si-robot"]']):
                        last_tick = now
                        log("[PR] Đã bấm 'Tôi không phải là robot'.")
            continue

    await dump(page, "pr_dang_nhap_that_bai")
    log("[PR] ❌ Đăng nhập chưa xong. URL: " + page.url)
    log("    → Xem các dòng [PR·net] phía trên để biết lỗi thật:")
    log("      · 'CHECK_NEEDED' = Cloudflare chưa qua (chạy lại thử).")
    log("      · 401/400 = sai email hoặc mật khẩu PR.SOCIAL.")
    log("      · requires_2fa = tài khoản bật 2FA → điền ô pr_code rồi chạy lại.")
    return False


# ----------------------------- Instagram -----------------------------

async def is_ig_logged_in(page):
    try:
        u = page.url or ""
        if "/accounts/login" in u or "/challenge" in u or "/two_factor" in u:
            return False
        if await page.locator('input[name="password"]').count():
            return False
        if await page.locator('svg[aria-label="Home"], svg[aria-label="Trang chủ"], a[href="/direct/inbox/"]').count():
            return True
        txt = (await page.locator("body").inner_text(timeout=3000)).lower()
        if "đăng nhập vào instagram" in txt or "log in to instagram" in txt:
            return False
        return len(txt.strip()) > 60
    except Exception:
        return False


async def dismiss_ig_dialogs(page):
    await click_if_visible(page, [
        'button:has-text("Không phải bây giờ")',
        'button:has-text("Not now")',
        'button:has-text("Not Now")',
        'button:has-text("Không, cảm ơn")',
        'button:has-text("No, thanks")',
        'button:has-text("Lưu thông tin đăng nhập")',
        'button:has-text("Save info")',
    ])


def ig_page_needs_code(url, text):
    u = (url or "")
    if "/challenge" in u or "two_factor" in u:
        return True
    t = (text or "").lower()
    return ("xác minh" in t and "mã" in t) or "verification code" in t or "security code" in t


async def login_ig(page, user, pwd, code):
    log("[IG] Mở https://www.instagram.com/ ...")
    # KHÔNG vào thẳng /accounts/login/ — IP máy chủ hay bị 429 ở URL đó.
    # Vào trang chủ (200) rồi dùng luôn form đăng nhập nằm sẵn trên đó.
    opened = False
    for url in (IG_HOME, IG_LOGIN):
        try:
            resp = await page.goto(url, wait_until="domcontentloaded", timeout=90000)
            code_http = resp.status if resp else 0
            log("[IG] %s → HTTP %d" % (url, code_http))
        except Exception as e:
            log("[IG] Không mở được %s (%s)" % (url, str(e)[:120]))
            continue
        await asyncio.sleep(3)
        await click_if_visible(page, [
            'button:has-text("Chấp nhận")',
            'button:has-text("Cho phép tất cả cookie")',
            'button:has-text("Allow all cookies")',
            'button:has-text("Allow essential and optional cookies")',
            'button:has-text("Chỉ cho phép cookie thiết yếu")',
            'button:has-text("Accept")',
        ])
        await dismiss_ig_dialogs(page)
        if await is_ig_logged_in(page):
            log("[IG] ✅ Đã có phiên đăng nhập sẵn.")
            return True
        if await page.locator('input[name="email"], input[name="username"]').count():
            opened = True
            break
    if not opened:
        await dump(page, "ig_khong_mo_duoc_form")
        log("[IG] ❌ Không mở được form đăng nhập Instagram. URL: " + page.url)
        log("    (HTTP 429 = Instagram đang chặn IP máy chủ — chạy lại sau ít phút / vài tiếng)")
        return False

    un = await wait_visible(page, ['input[name="email"]', 'input[name="username"]', 'input[type="text"]'], timeout=15)
    if not un:
        await dump(page, "ig_khong_thay_o_tai_khoan")
        log("[IG] ❌ Không thấy ô tài khoản. URL: " + page.url)
        return False
    pw = await wait_visible(page, ['input[name="pass"]', 'input[name="password"]'], timeout=10)
    if not pw:
        await dump(page, "ig_khong_thay_o_mat_khau")
        log("[IG] ❌ Không thấy ô mật khẩu. URL: " + page.url)
        return False

    await fill_like_human(un, user)
    await fill_like_human(pw, pwd)
    await click_if_visible(page, [
        'input[type="submit"]', 'button[type="submit"]',
        'button:has-text("Đăng nhập")', 'button:has-text("Log in")', 'button:has-text("Log In")',
    ])
    try:
        await pw.press("Enter")
    except Exception:
        pass
    log("[IG] Đã gửi form đăng nhập, chờ...")

    code_sent = False
    deadline = time.time() + 90
    while time.time() < deadline:
        await asyncio.sleep(2)
        await dismiss_ig_dialogs(page)

        if await is_ig_logged_in(page):
            log("[IG] ✅ Đăng nhập xong.")
            return True

        try:
            txt = await page.locator("body").inner_text(timeout=3000)
        except Exception:
            txt = ""
        low = txt.lower()

        if "sai thông tin đăng nhập" in low or "incorrect" in low or "không đúng" in low:
            await dump(page, "ig_sai_mat_khau")
            log("[IG] ❌ Sai username hoặc mật khẩu Instagram.")
            return False

        if "hạn chế tần suất" in low or "rate limit" in low or "thử lại sau" in low or "try again later" in low:
            await dump(page, "ig_bi_chan")
            log("[IG] ❌ Instagram đang tạm chặn IP này (rate limit). Chạy lại sau vài giờ.")
            return False

        if ig_page_needs_code(page.url, txt):
            if not code:
                await dump(page, "ig_can_ma_2fa")
                log("[IG] ⚠️ Instagram đang hỏi mã xác minh / 2FA.")
                log("    → Chạy lại workflow và điền ô 'ig_code'.")
                return False
            if not code_sent:
                el = await wait_visible(page, [
                    'input[name="verificationCode"]', 'input[name="security_code"]',
                    'input[name="email"]', 'input[type="tel"]', 'input[type="text"]',
                ], timeout=8)
                if el:
                    await fill_like_human(el, code)
                    code_sent = True
                    await submit_form(page, ["Tiếp tục", "Continue", "Xác nhận", "Confirm", "Gửi", "Submit"])
                    log("[IG] Đã gửi mã xác minh, chờ...")
                    await asyncio.sleep(4)

    await dismiss_ig_dialogs(page)
    if await is_ig_logged_in(page):
        log("[IG] ✅ Đăng nhập xong.")
        return True

    await dump(page, "ig_dang_nhap_that_bai")
    log("[IG] ❌ Đăng nhập chưa xong. URL: " + page.url)
    return False


# ------------------------------- main -------------------------------

async def launch_browser(p):
    headless = not bool(os.environ.get("DISPLAY"))
    log("(chế độ trình duyệt: %s)" % ("headless" if headless else "có màn hình ảo xvfb"))
    args = [
        "--disable-blink-features=AutomationControlled",
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--disable-gpu",
    ]
    # Ưu tiên Google Chrome thật (runner GitHub có sẵn) — Cloudflare Turnstile dễ qua hơn Chromium.
    import shutil
    cands = [{"channel": "chrome"}, {}]
    for name in ("google-chrome", "chromium", "chromium-browser"):
        path = shutil.which(name)
        if path:
            cands.append({"executable_path": path})
    last_err = None
    for kw in cands:
        try:
            b = await p.chromium.launch(headless=headless, args=args, **kw)
            if kw.get("channel"):
                log("(trình duyệt: Google Chrome)")
            return b
        except Exception as e:
            last_err = e
            continue
    raise RuntimeError("Không mở được trình duyệt: %s" % last_err)


async def new_ctx(browser):
    ctx = await browser.new_context(
        locale="vi-VN",
        timezone_id="Asia/Ho_Chi_Minh",
        viewport={"width": 1280, "height": 900},
    )
    await ctx.add_init_script(STEALTH_JS)
    return ctx


async def main():
    acc = (os.environ.get("ACC") or "acc1").strip().lower() or "acc1"
    pr_user = (os.environ.get("PR_USER") or "").strip()
    pr_pass = os.environ.get("PR_PASS") or ""
    pr_code = (os.environ.get("PR_CODE") or "").strip()
    ig_user = (os.environ.get("IG_USER") or "").strip()
    ig_pass = os.environ.get("IG_PASS") or ""
    ig_code = (os.environ.get("IG_CODE") or "").strip()

    missing = [k for k, v in (
        ("PR_USER", pr_user), ("PR_PASS", pr_pass),
        ("IG_USER", ig_user), ("IG_PASS", ig_pass),
    ) if not v]
    if missing:
        log("❌ Thiếu thông tin bắt buộc: " + ", ".join(missing))
        log("   → Bấm Run workflow lại và điền đủ các ô trong form.")
        return 2

    log("=== Login headless cho %s ===" % acc)

    ok_pr = ok_ig = False
    async with async_playwright() as p:
        browser = await launch_browser(p)

        # PR.SOCIAL — context riêng
        pr_ctx = await new_ctx(browser)
        try:
            pr_page = await pr_ctx.new_page()
            attach_pr_netlog(pr_page)
            ok_pr = await login_pr(pr_page, pr_user, pr_pass, pr_code)
            if ok_pr:
                pr_ctx_path = SESSIONS / ("%s_pr.json" % acc)
                await pr_ctx.storage_state(path=str(pr_ctx_path))
                log("[PR] Đã lưu %s (%d KB)" % (pr_ctx_path.name, pr_ctx_path.stat().st_size // 1024))
        except Exception as e:
            log("[PR] ❌ Lỗi khi đăng nhập: %s" % e)
        finally:
            await pr_ctx.close()

        # Instagram — context riêng
        ig_ctx = await new_ctx(browser)
        try:
            ig_page = await ig_ctx.new_page()
            ok_ig = await login_ig(ig_page, ig_user, ig_pass, ig_code)
            if ok_ig:
                ig_ctx_path = SESSIONS / ("%s_ig.json" % acc)
                await ig_ctx.storage_state(path=str(ig_ctx_path))
                log("[IG] Đã lưu %s (%d KB)" % (ig_ctx_path.name, ig_ctx_path.stat().st_size // 1024))
        except Exception as e:
            log("[IG] ❌ Lỗi khi đăng nhập: %s" % e)
        finally:
            await ig_ctx.close()

        await browser.close()

    log("")
    if not (ok_pr and ok_ig):
        log("❌ Chưa đủ session để in ra (PR: %s | IG: %s)."
            % ("OK" if ok_pr else "LỖI", "OK" if ok_ig else "LỖI"))
        log("   → Đọc các dòng [PR·net] / ❌ ở trên để biết lỗi thật.")
        log("   → Ảnh debug-*.png nằm trong Artifacts của run này.")
        log("   → Sửa theo gợi ý rồi bấm Run workflow lại.")
        return 1

    up = acc.upper()
    pr_b64 = base64.b64encode((SESSIONS / ("%s_pr.json" % acc)).read_bytes()).decode()
    ig_b64 = base64.b64encode((SESSIONS / ("%s_ig.json" % acc)).read_bytes()).decode()
    lines = ["SESSION_%s_PR=%s" % (up, pr_b64), "SESSION_%s_IG=%s" % (up, ig_b64)]

    out = SESSIONS / ("session_%s.txt" % acc)
    out.write_text("\n".join(lines) + "\n", encoding="utf-8")

    log("")
    log("=" * 62)
    log("XONG! Copy 2 dòng dưới đây vào GitHub Secrets:")
    log("  Settings → Secrets and variables → Actions → New repository secret")
    log("=" * 62)
    for ln in lines:
        log(ln)
    log("=" * 62)
    log("Tên secret: SESSION_%s_PR  và  SESSION_%s_IG" % (up, up))
    log("Mẹo: 2 dòng này cũng có trên trang Summary của run (mở bằng điện thoại copy dễ hơn).")
    log("Xong việc thì xoá run này đi cho sạch log (run → ... → Delete workflow run).")

    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        try:
            with open(summary, "a", encoding="utf-8") as f:
                f.write("## ✅ Session %s\n\n" % acc)
                f.write("Copy 2 dòng này vào **Settings → Secrets and variables → Actions**:\n\n")
                f.write("```text\n" + "\n".join(lines) + "\n```\n\n")
                f.write("Tên secret: `SESSION_%s_PR` và `SESSION_%s_IG`\n" % (up, up))
        except Exception:
            pass

    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
