#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Đăng nhập PR.SOCIAL + Instagram headless ngay trên GitHub Actions.
Dùng khi KHÔNG có máy tính: Actions → "Login (tao session)" → Run workflow.

Biến môi trường:
    ACC          acc1 / acc2 / acc3
    PR_USER      email / tài khoản PR.SOCIAL
    PR_PASS      mật khẩu PR.SOCIAL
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

UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

PR_LOGIN = "https://pr.social/login"
IG_LOGIN = "https://www.instagram.com/accounts/login/"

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
    sels = ['button[type="submit"]', 'input[type="submit"]', "form button"]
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
        if "/login" in u or "/signin" in u or "/register" in u:
            return False
        if await page.locator('input[type="password"]').count():
            return False
        txt = await page.locator("body").inner_text(timeout=3000)
        return len(txt.strip()) > 40
    except Exception:
        return False


async def pr_turnstile_token(page):
    try:
        return await page.evaluate(
            """() => { const el = document.querySelector('input[name="cf-turnstile-response"]');
                       return el ? (el.value || '').length : -1; }"""
        )
    except Exception:
        return -1


async def solve_pr_turnstile(page):
    """Bấm nút 'Tôi không phải là robot' rồi bấm checkbox trong iframe Cloudflare."""
    try:
        btn = page.locator("button.si-robot")
        if await btn.count():
            await btn.first.click(timeout=5000)
            log("[PR] Đã bấm 'Tôi không phải là robot' — chờ Cloudflare xác minh...")
    except Exception:
        pass

    for attempt in range(3):
        await asyncio.sleep(3)
        if await pr_turnstile_token(page) > 0:
            log("[PR] ✅ Cloudflare đã xác minh xong.")
            return True
        # bấm checkbox nằm trong iframe turnstile
        try:
            for f in page.frames:
                if "challenges.cloudflare.com" in (f.url or ""):
                    fe = await f.frame_element()
                    bb = await fe.bounding_box()
                    if bb:
                        await page.mouse.click(bb["x"] + 30, bb["y"] + bb["height"] / 2)
                        log("[PR] Đã bấm checkbox xác minh (lần %d)." % (attempt + 1))
                    break
        except Exception:
            pass

    deadline = time.time() + 35
    while time.time() < deadline:
        await asyncio.sleep(2)
        if await pr_turnstile_token(page) > 0:
            log("[PR] ✅ Cloudflare đã xác minh xong.")
            return True
    return False


async def login_pr(page, user, pwd):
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

    await solve_pr_turnstile(page)

    # bấm nút Đăng nhập thật của PR.SOCIAL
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
    log("[PR] Đã gửi form đăng nhập, chờ vào trang chính...")

    deadline = time.time() + 45
    while time.time() < deadline:
        await asyncio.sleep(2)
        if await is_pr_logged_in(page):
            log("[PR] ✅ Đăng nhập xong.")
            return True

    await dump(page, "pr_dang_nhap_that_bai")
    log("[PR] ❌ Đăng nhập chưa xong. URL: " + page.url)
    log("    (có thể sai mật khẩu, hoặc Cloudflare chưa xác minh xong)")
    return False


# ----------------------------- Instagram -----------------------------

def ig_url_needs_code(u):
    u = u or ""
    return ("/challenge" in u) or ("two_factor" in u) or ("/accounts/login" not in u and "/accounts/" in u)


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
    ])


async def login_ig(page, user, pwd, code):
    log("[IG] Mở trang đăng nhập Instagram ...")
    await page.goto(IG_LOGIN, wait_until="domcontentloaded", timeout=90000)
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

    un = await wait_visible(page, ['input[name="username"]', 'input[name="email"]', 'input[type="text"]'], timeout=25)
    if not un:
        await dump(page, "ig_khong_thay_o_tai_khoan")
        log("[IG] ❌ Không thấy ô tài khoản. URL: " + page.url)
        return False
    pw = await wait_visible(page, ['input[name="password"]'], timeout=10)
    if not pw:
        await dump(page, "ig_khong_thay_o_mat_khau")
        log("[IG] ❌ Không thấy ô mật khẩu. URL: " + page.url)
        return False

    await fill_like_human(un, user)
    await fill_like_human(pw, pwd)
    await submit_form(page, ["Đăng nhập", "Log in", "Log In"])

    code_used = False
    deadline = time.time() + 75
    while time.time() < deadline:
        await asyncio.sleep(2)
        await dismiss_ig_dialogs(page)

        if await is_ig_logged_in(page):
            log("[IG] ✅ Đăng nhập xong.")
            return True

        if ig_url_needs_code(page.url) and code and not code_used:
            log("[IG] Instagram đang hỏi mã xác minh — điền IG_CODE ...")
            el = await wait_visible(page, [
                'input[name="verificationCode"]', 'input[name="security_code"]',
                'input[name="email"]', 'input[type="tel"]', 'input[type="text"]',
            ], timeout=8)
            if el:
                await fill_like_human(el, code)
                code_used = True
                await submit_form(page, ["Tiếp tục", "Continue", "Xác nhận", "Confirm", "Gửi", "Submit"])
                await asyncio.sleep(4)
                continue

    await dismiss_ig_dialogs(page)
    if await is_ig_logged_in(page):
        log("[IG] ✅ Đăng nhập xong.")
        return True

    await dump(page, "ig_dang_nhap_that_bai")
    log("[IG] ❌ Đăng nhập chưa xong. URL: " + page.url)
    log("    (nếu trang hỏi mã 2FA hoặc mã gửi về email/SĐT → chạy lại workflow và điền ô IG_CODE)")
    return False


# ------------------------------- main -------------------------------

async def new_ctx(browser):
    ctx = await browser.new_context(
        locale="vi-VN",
        timezone_id="Asia/Ho_Chi_Minh",
        viewport={"width": 1280, "height": 900},
        user_agent=UA,
    )
    await ctx.add_init_script(STEALTH_JS)
    return ctx


async def main():
    acc = (os.environ.get("ACC") or "acc1").strip().lower() or "acc1"
    pr_user = (os.environ.get("PR_USER") or "").strip()
    pr_pass = os.environ.get("PR_PASS") or ""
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
        headless = not bool(os.environ.get("DISPLAY"))
        log("(chế độ trình duyệt: %s)" % ("headless" if headless else "có màn hình ảo xvfb"))
        browser = await p.chromium.launch(
            headless=headless,
            args=[
                "--disable-blink-features=AutomationControlled",
                "--no-sandbox",
                "--disable-dev-shm-usage",
                "--disable-gpu",
            ],
        )

        # PR.SOCIAL — context riêng
        pr_ctx = await new_ctx(browser)
        try:
            pr_page = await pr_ctx.new_page()
            ok_pr = await login_pr(pr_page, pr_user, pr_pass)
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
        log("   → Mở mục Artifacts của run này, xem ảnh debug-*.png để biết trang đứng ở đâu.")
        log("   → Rồi bấm Run workflow lại (sai mật khẩu / captcha / cần mã 2FA thì điền lại cho đúng).")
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
