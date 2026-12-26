# PR-IG Bot — trạng thái

- Phiên bản: v1.0 (2026-12-26)
- Mục tiêu: chuyển app APK PR.SOCIAL IG Bot 3Acc sang bot Telegram chạy trên GitHub Actions.
- Đã có:
  - engines/pr_dom_engine.js, engines/ig_dom_engine.js (trích từ APK v5.9.1)
  - worker.py — Playwright: 2 browser context/acc (PR + IG), vòng lặp task → IG action → check → next
  - bot.py — Telegram long-polling: /run /stop /status /acc /log + nút inline
  - login.py — đăng nhập thủ công trên PC, lưu storage_state + xuất base64
  - .github/workflows/bot.yml — cron 15', concurrency group, cache sessions, timeout 355'
  - config.json — 3 acc (acc1..acc3), bật follow + like, comment tắt
- Giới hạn đã biết:
  - Job GitHub Actions tối đa 6h → bot tự thoát ở 300 phút, job sau tiếp quản.
  - Session lưu bằng actions/cache (cập nhật cookie mỗi phiên), hoặc từ GitHub Secrets (base64).
  - comment: false mặc định (cần lấy mẫu câu từ panel PR.SOCIAL, dễ trượt).
- Chưa test thực tế với acc thật (cần session của user).

- 2026-12-26 (v1.1):
  - Thêm `login_headless.py` + `.github/workflows/login.yml` (workflow_dispatch): đăng nhập PR.SOCIAL + IG headless ngay trên Actions, in 2 dòng base64 ra log + Summary + artifact `session-<acc>` (3 ngày).
  - PR.SOCIAL: selector thật `input[data-f=email]`, `input[data-f=pass]`, nút `button[data-go=si-in]`; bấm `button.si-robot` + checkbox Cloudflare Turnstile (iframe challenges.cloudflare.com) trước khi submit.
  - Chạy qua `xvfb-run` để trình duyệt có màn hình ảo (Turnstile dễ pass hơn headless thuần).
  - Lỗi sẽ dump ảnh + HTML + text vào `debug/` → upload artifact.

- 2026-12-26 (v1.2 — sửa lỗi login):
  - PR.SOCIAL: bỏ cách tick Cloudflare rồi bấm "Đăng nhập" thủ công. Giờ bấm 1 lần để trang tự chạy
    (tsGot → siSend), theo dõi trạng thái `.si-robot` (ask/wait/ok/fail), tick checkbox qua frame_element
    của Turnstile, tự bấm "Thử lại" khi fail, chờ 150s. Thêm log `[PR·net]` cho /api/auth/* (login,
    robot-report, me) để thấy lỗi thật (CHECK_NEEDED / 401 / requires_2fa).
  - Thêm xử lý 2FA PR.SOCIAL (ô `pr_code` trong workflow → điền `input[data-f=code]` + bấm si-code).
  - Dùng Google Chrome thật (channel=chrome) + fallback chromium; BỎ đổi User-Agent (trước set UA Windows
    trên trình duyệt Linux → lệch nền tảng, Cloudflare nghi ngờ).
  - is_pr_logged_in giờ kiểm tra bằng fetch /api/auth/me.
  - IG: KHÔNG mở /accounts/login/ nữa (bị 429 từ IP GitHub) → mở https://www.instagram.com/ (200, form
    đăng nhập nằm sẵn: input[name=email] + input[name=pass]) → submit. Bắt lỗi sai mật khẩu / rate-limit
    / 2FA rõ ràng.
  - Đã test cục bộ bằng acc giả: IG mở được HTTP 200 và báo đúng "sai thông tin đăng nhập";
    PR trong sandbox bị Cloudflare trả 600010 (sandbox chặn mạng tới Cloudflare) — trên Actions cần chạy lại để xem log.
