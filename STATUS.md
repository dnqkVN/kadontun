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
