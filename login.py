#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Đăng nhập PR.SOCIAL + Instagram trên máy của bạn và lưu session.

Cách dùng:
    python login.py            # chọn acc (acc1 / acc2 / acc3)
    python login.py acc2       # đăng nhập thẳng cho acc2

Kết quả:
    sessions/<acc>_pr.json   — session PR.SOCIAL
    sessions/<acc>_ig.json   — session Instagram
    secrets.txt              — chuỗi base64 để dán vào GitHub Secrets

Yêu cầu (chỉ lần đầu):
    pip install -r requirements.txt
    python -m playwright install chromium
"""

import base64
import sys
from pathlib import Path

BASE = Path(__file__).resolve().parent
SESSIONS = BASE / "sessions"
SESSIONS.mkdir(exist_ok=True)

UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

PR_LOGIN = "https://pr.social/login"
IG_LOGIN = "https://www.instagram.com/accounts/login/"


def line():
    print("-" * 62)


def login_flow(browser, acc, kind, url, label, check_js):
    """Mở 1 cửa sổ Chromium, đợi người dùng đăng nhập xong thì lưu storage_state."""
    line()
    print(f"[{acc}] Đang mở trang đăng nhập {label} ...")
    ctx = browser.new_context(
        locale="vi-VN",
        viewport={"width": 1280, "height": 900},
        user_agent=UA,
    )
    page = ctx.new_page()
    try:
        page.goto(url, wait_until="domcontentloaded", timeout=60000)
    except Exception as e:
        print(f"  ⚠️ Không mở được trang: {e}")

    print()
    print(f"  1) Cửa sổ trình duyệt vừa mở — hãy ĐĂNG NHẬP {label} bằng tài khoản của bạn.")
    print("  2) Đăng nhập xong (vào được trang chính) thì quay lại đây bấm Enter.")
    try:
        input("  >>> Bấm Enter khi đã đăng nhập xong: ")
    except EOFError:
        pass

    # Kiểm tra nhanh xem đã đăng nhập chưa
    try:
        ok = page.evaluate(check_js)
    except Exception:
        ok = False
    if not ok:
        print(f"  ⚠️ Có vẻ bạn CHƯA đăng nhập xong {label} (vẫn thấy trang login).")

    path = SESSIONS / f"{acc}_{kind}.json"
    ctx.storage_state(path=str(path))
    print(f"  ✅ Đã lưu session: {path.name}  ({path.stat().st_size // 1024} KB)")
    ctx.close()
    return path


def main():
    acc = sys.argv[1].strip().lower() if len(sys.argv) > 1 else ""
    if not acc:
        acc = (input("Nhập tên acc (vd acc1): ").strip() or "acc1").lower()

    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print("Chưa cài Playwright. Chạy trước:\n"
              "    pip install -r requirements.txt\n"
              "    python -m playwright install chromium")
        return 1

    print()
    print("=" * 62)
    print(f"  ĐĂNG NHẬP {acc.upper()}  —  PR.SOCIAL  +  Instagram")
    print("=" * 62)

    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=False,
            args=["--disable-blink-features=AutomationControlled"],
        )

        pr_path = login_flow(
            browser, acc, "pr", PR_LOGIN, "PR.SOCIAL",
            "!document.querySelector('input[type=password]') && "
            "!location.pathname.startsWith('/login')",
        )
        ig_path = login_flow(
            browser, acc, "ig", IG_LOGIN, "INSTAGRAM",
            "!document.querySelector('input[name=\"password\"]') && "
            "(() => { const u = location.pathname; "
            "return !u.startsWith('/accounts/login') && !u.startsWith('/challenge'); })()",
        )
        browser.close()

    # Xuất base64 để dán vào GitHub Secrets
    acc_up = acc.upper()
    lines_out = []
    lines_out.append(f"SESSION_{acc_up}_PR={base64.b64encode(pr_path.read_bytes()).decode()}")
    lines_out.append(f"SESSION_{acc_up}_IG={base64.b64encode(ig_path.read_bytes()).decode()}")

    out_file = BASE / "secrets.txt"
    out_file.write_text("\n".join(lines_out) + "\n", encoding="utf-8")

    line()
    print("XONG! Đã lưu:")
    print(f"  - {pr_path.name}")
    print(f"  - {ig_path.name}")
    print()
    print("Bước tiếp theo — thêm 2 secret vào GitHub:")
    print("  Repo → Settings → Secrets and variables → Actions → New repository secret")
    print(f"  • Tên: SESSION_{acc_up}_PR   | Value: (dòng đầu trong file secrets.txt)")
    print(f"  • Tên: SESSION_{acc_up}_IG   | Value: (dòng thứ hai trong file secrets.txt)")
    print()
    print(f"  Chuỗi base64 đã được ghi ra file: {out_file}")
    print("  (mở file bằng Notepad / VS Code để copy từng dòng)")
    line()
    return 0


if __name__ == "__main__":
    sys.exit(main())
