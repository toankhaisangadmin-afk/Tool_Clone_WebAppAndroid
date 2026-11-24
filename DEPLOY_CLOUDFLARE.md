# Hướng dẫn triển khai Repokit lên Cloudflare

Dự án đã được chuẩn hóa để chạy mượt mà với **Cloudflare Workers + Static Assets** (lệnh `npx wrangler deploy`), không phụ thuộc Express hay Node `fs`/`dns` khi chạy ở edge.

## 1. Triển khai bằng Cloudflare Workers Builds (Khuyên dùng — khớp với `npx wrangler deploy`)
- **Build command**: `npm run build` *(hoặc để trống, `wrangler.toml` đã tự khai báo `[build] command = "npm run build"`)*
- **Deploy command**: `npx wrangler deploy`
- **Compatibility flags**: Đã khai báo sẵn `nodejs_compat` trong `wrangler.toml`
- **Node.js version**: `.node-version` (`22`)

## 2. Cấu hình Biến môi trường (Variables & Secrets)
Vào **Settings → Variables and Secrets** (mục biến Runtime ở phía trên, **không** đặt trong *Build → Build variables and secrets*) trên Cloudflare Worker và thêm:
- `GEMINI_API_KEY`: API key Gemini của bạn (nên chọn kiểu **Secret / Encrypt**; tệp `wrangler.toml` đã bật sẵn `keep_vars = true` để không bị ghi đè khi deploy lại).
- `RESEND_API_KEY` hoặc `EMAIL_WEBHOOK_URL` *(tùy chọn)*: để gửi email thông báo hoàn tất gói tới `toankhaisangadmin@gmail.com`.
- Sau khi deploy xong, mở `<domain-worker>/api/health` để kiểm tra `"geminiConfigured": true`.

## 3. Cho phép đăng nhập Gmail trên tên miền Cloudflare
Sau khi deploy xong lần đầu và nhận được URL (ví dụ `https://repokit-cloner.<subdomain>.workers.dev`), hãy mở **Firebase Console → Project `gen-lang-client-0581314937` → Authentication → Settings → Authorized domains** và thêm tên miền `workers.dev` (hoặc tên miền riêng của bạn) vào danh sách cho phép.
