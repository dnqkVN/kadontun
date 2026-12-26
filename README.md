# PR.SOCIAL × Instagram Bot (GitHub Actions)

Bot Telegram tự làm nhiệm vụ PR.SOCIAL (follow / like / comment Instagram) bằng Chromium chạy trong
GitHub Actions. Mỗi acc có 2 session riêng: PR.SOCIAL + Instagram.

Luồng của bot cho từng nhiệm vụ:

1. Lọc loại nhiệm vụ → chọn task ngon nhất trong danh sách → bấm thẻ → bấm **Bắt đầu**
2. Lấy link Instagram của nhiệm vụ
3. Mở link đó bằng session Instagram (tab riêng) → cuộn lên/xuống như người thật → bấm **Theo dõi / Thích / Bình luận**
4. Quay lại PR.SOCIAL → **Kiểm tra** → chờ xác nhận
5. Bấm **Nhiệm vụ tiếp theo** → nghỉ ngẫu nhiên 2–6s → lặp lại liên tục

---

## Cấu trúc

```
.github/workflows/bot.yml   # workflow GitHub Actions (cron 15 phút)
bot.py                      # Telegram bot (điều khiển, long-polling)
worker.py                   # vòng lặp Playwright thực thi nhiệm vụ
login.py                    # đăng nhập thủ công trên máy bạn → lưu session
login_headless.py           # đăng nhập headless trên GitHub Actions (không cần PC)
.github/workflows/login.yml # workflow Login (tao session) — Run workflow điền form
engines/pr_dom_engine.js    # bộ chọn DOM của PR.SOCIAL (từ app APK)
engines/ig_dom_engine.js    # bộ nhận diện nút Follow/Like/Comment Instagram
config.json                 # danh sách acc + cấu hình
requirements.txt
sessions/                   # chứa session sau khi chạy login.py
```

---

## Bước 1 — Tạo bot Telegram

1. Chat với **@BotFather** → `/newbot` → đặt tên → copy **token**.
2. Chat với **@userinfobot** → copy số **ID** của bạn (đây là `ADMIN_ID`).

---

## Bước 2 — Đưa code lên GitHub

- Tạo repo mới trên GitHub (khuyên dùng **Public** — Actions chạy không giới hạn phút).
- Upload toàn bộ thư mục này lên repo, **giữ nguyên** thư mục `.github/workflows/`.

Cách chắc ăn nhất (giữ được thư mục ẩn `.github`):

```
cd pr-ig-bot
git init
git remote add origin https://github.com/<username>/<ten-repo>.git
git add .
git commit -m "init"
git push -u origin main
```

> Repo **Private** chỉ có 2000 phút Actions/tháng (≈ 33 giờ) → không đủ chạy 24/7.

---

## Bước 3 — Đăng nhập lấy session

Có 2 cách: **cách 1 dùng điện thoại, không cần máy tính**; cách 2 chạy trên PC.

### Cách 1 — Login ngay trên GitHub Actions (không cần PC)

1. Vào tab **Actions** → chọn workflow **Login (tao session)** → **Run workflow**.
2. Điền form:
   - `acc`: `acc1` / `acc2` / `acc3`
   - `pr_user`, `pr_pass`: tài khoản PR.SOCIAL
   - `ig_user`, `ig_pass`: tài khoản Instagram
   - `ig_code`: để trống, chỉ điền nếu Instagram đòi mã 2FA
3. Bấm **Run workflow**, chờ ~2–4 phút.
4. Mở job vừa chạy → phần **Summary** (hoặc log) có 2 dòng:

   ```
   SESSION_ACC1_PR=...
   SESSION_ACC1_IG=...
   ```

   Copy từng dòng → **Settings → Secrets and variables → Actions → New repository secret**
   với tên `SESSION_ACC1_PR` và `SESSION_ACC1_IG`.
5. Xong thì **xoá run đó** (run → dấu `...` → Delete workflow run) cho sạch log.

> ⚠️ Khi chạy login nên để repo **Private** (log có session). Nếu bị Cloudflare/2FA chặn,
> mở mục **Artifacts** của run có ảnh chụp màn hình debug để xem đang đứng ở đâu.
> Repo đang Public vẫn chạy được login — chỉ cần xoá run ngay sau khi copy session.

### Cách 2 — Chạy trên máy của bạn (`login.py`)

## Bước 3b — Đăng nhập thủ công trên máy tính


Cài 1 lần duy nhất:

```
pip install -r requirements.txt
python -m playwright install chromium
```

Sau đó với từng acc:

```
python login.py acc1
python login.py acc2
python login.py acc3
```

Một cửa sổ Chromium sẽ mở ra:

- Đăng nhập PR.SOCIAL bằng tài khoản của bạn → xong quay lại terminal bấm **Enter**
- Tiếp theo là trang đăng nhập Instagram → đăng nhập → quay lại bấm **Enter**

Kết quả: `sessions/acc1_pr.json`, `sessions/acc1_ig.json`, ... và file `secrets.txt`
(chứa 2 dòng base64 cho từng acc).

### Đưa session lên GitHub — chọn 1 trong 2 cách

**Cách A (khuyên dùng, dùng được với repo Public):**

Repo → **Settings → Secrets and variables → Actions → New repository secret**, thêm:

| Tên secret        | Giá trị                          |
|-------------------|----------------------------------|
| `BOT_TOKEN`       | token của @BotFather             |
| `ADMIN_ID`        | ID Telegram của bạn              |
| `SESSION_ACC1_PR` | dòng `SESSION_ACC1_PR=...` trong `secrets.txt`   |
| `SESSION_ACC1_IG` | dòng `SESSION_ACC1_IG=...`                        |
| `SESSION_ACC2_PR` | ...                              |
| `SESSION_ACC2_IG` | ...                              |
| `SESSION_ACC3_PR` | ...                              |
| `SESSION_ACC3_IG` | ...                              |

**Cách B (repo Private):** commit luôn thư mục `sessions/` vào repo. Đơn giản nhưng
private repo bị giới hạn phút Actions.

---

## Bước 4 — Bật bot

1. Vào tab **Actions** → chọn **PR-IG Bot** → **Run workflow**.
2. Chờ ~2 phút cho job khởi động, rồi mở Telegram chat với bot của bạn.
3. Gõ `/start` → bấm **▶️ Bắt đầu chạy**.

---

## Bot chạy 24/7 kiểu gì?

- Workflow có **cron 15 phút/lần** + `concurrency` → luôn chỉ có 1 job chạy.
- Mỗi job chạy tối đa **300 phút** (`max_runtime_minutes` trong `config.json`) rồi **tự thoát gọn**;
  job kế tiếp được cron dựng lên tiếp tục luôn.
- Session được **cache** lại giữa các job (`actions/cache`) và tự cập nhật cookie mới.
- Giới hạn cứng của GitHub là 6 giờ/job nên bot không bao giờ chạm ngưỡng đó.

> ⚠️ GitHub tự tắt cron nếu repo **60 ngày không có commit/hoạt động nào**.
> Thỉnh thoảng vào Actions bấm **Run workflow** 1 lần (hoặc sửa 1 dòng trong repo) là cron sống lại.

---

## Lệnh trong Telegram

| Lệnh | Chức năng |
|------|-----------|
| `/start` | Menu + nút bấm |
| `/run` | Bắt đầu chạy tất cả acc |
| `/stop` | Dừng |
| `/status` | Trạng thái từng acc (✅ thành công / ❌ lỗi) |
| `/acc` | Kiểm tra đã có session chưa |
| `/log` | 25 dòng log gần nhất |

Nút bấm: ▶️ Bắt đầu · ⏹ Dừng · 📊 Trạng thái · 👤 Tài khoản · 📜 Log

---

## Chỉnh cấu hình — `config.json`

```json
{
  "accounts": [
    {"id": "acc1", "enabled": true},
    {"id": "acc2", "enabled": true},
    {"id": "acc3", "enabled": true}
  ],
  "allowed": { "follow": true, "like": true, "comment": false },
  "max_concurrent": 3,
  "settings": {
    "min_delay_sec": 2,
    "max_delay_sec": 6,
    "break_every_tasks": 12,
    "break_min_sec": 60,
    "break_max_sec": 180,
    "max_runtime_minutes": 300
  }
}
```

- `allowed.comment`: để `false` mặc định (bình luận cần lấy mẫu câu trên PR.SOCIAL, dễ trượt). Bật lên nếu muốn.
- `break_every_tasks`: cứ 12 task thì nghỉ dài 60–180s.
- Thêm acc thứ 4, 5...: thêm vào `accounts`, thêm 2 dòng `SESSION_ACCx_PR/IG` vào workflow và tạo secret tương ứng.

---

## Gặp lỗi

| Hiện tượng | Xử lý |
|------------|-------|
| Bot không trả lời | Kiểm tra secret `BOT_TOKEN` + `ADMIN_ID` đã đúng chưa |
| Trạng thái `session_dead` | Session hết hạn → chạy lại workflow **Login (tao session)** (hoặc `python login.py <acc>` trên PC) → cập nhật secret |
| Trạng thái `no_session` | Chưa thêm secret session, hoặc secret đặt sai tên |
| `no_task` liên tục | Hết task trên PR.SOCIAL hoặc bộ lọc không khớp |
| Acc bị Instagram chặn tạm thời | Bot tự nghỉ 2–5 phút rồi làm tiếp |

**Lưu ý:** runner của GitHub Actions dùng IP datacenter (Azure). Instagram soi kỹ IP này hơn
IP nhà, nên lúc đăng nhập trên `login.py` hãy để không bị checkpoint — nếu bị bắt xác minh,
xác minh luôn trong cửa sổ đó rồi mới bấm Enter.

**Không bao giờ** commit `sessions/*.json` vào repo Public — ai cũng chiếm được acc.

---

## Lỗi login trên GitHub Actions (v1.2 — đã sửa)

Hai lỗi hay gặp khi chạy workflow **Login (tao session)**:

**1. PR.SOCIAL đứng ở trang đăng nhập** — script cũ tick ô Cloudflare kiểu đoán rồi bấm
"Đăng nhập" luôn dù máy chủ chưa nhận được token. Bản v1.2:
- Bấm "Đăng nhập" một lần rồi để trang **tự gửi form** khi Cloudflare xong.
- Dùng Google Chrome thật (runner có sẵn) + xvfb, không đổi User-Agent (lệch nền tảng dễ bị bắt).
- Tự bấm "Thử lại" khi Cloudflare fail, chờ tối đa 150 giây.
- In log `[PR·net] ...` — xem dòng cuối để biết lỗi thật:
  - `CHECK_NEEDED` = Cloudflare chưa qua → chạy lại (đôi khi vài lần mới qua).
  - `401 / 400` = **sai email hoặc mật khẩu PR.SOCIAL**.
  - `requires_2fa` = tài khoản bật 2FA → chạy lại workflow và điền ô **`pr_code`** (mã 6 số trong Telegram / app PR.SOCIAL).

**2. Instagram báo `ERR_HTTP_RESPONSE_CODE_FAILURE`** — GitHub IP datacenter thường bị HTTP 429
ở `/accounts/login/`. Bản v1.2 **không vào URL đó nữa**: mở trang chủ `https://www.instagram.com/`
(200 OK, form đăng nhập nằm sẵn ở đó) rồi đăng nhập từ đó.
- Nếu vẫn `HTTP 429` → IP đang bị chặn tạm, chạy lại sau ít phút / vài tiếng.
- Nếu báo "Bạn đã nhập sai thông tin đăng nhập" → sai username/mật khẩu IG.
- IG hỏi mã xác minh → chạy lại workflow, điền ô `ig_code`.
