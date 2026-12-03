# QUY CHUẨN KIẾN TRÚC CLOUDFLARE FULL-STACK + GMAIL AUTH (AI STUDIO BLUEPRINT)

> **Hướng dẫn cho AI khi khởi tạo dự án mới**: Đọc toàn bộ quy chuẩn dưới đây trước khi viết mã nguồn. Mọi thiết kế database, API, media, xác thực và CI/CD phải tuân thủ kiến trúc này ngay từ lượt đầu tiên.

---

## 1. Kiến trúc Hạ tầng Mục tiêu (Cloudflare-Native + Dev Parity)
- **Môi trường Production (Cloudflare)**:
  - **Frontend + Edge API**: Cloudflare Workers with Static Assets (`wrangler.toml`, `not_found_handling = "single-page-application"`, `run_worker_first = ["/api/*", "/media/*"]`, `[placement] mode = "smart"`).
  - **Database**: Cloudflare **D1** (SQLite tại Edge) với migration chuẩn đặt tại `cloudflare/d1/migrations/0001_initial_schema.sql` và `cloudflare/d1/seed.sql`.
  - **Media & Kho Backup**: Cloudflare **R2** (0đ phí băng thông, phục vụ qua `/media/*` với `ETag`, `304`, `Cache-Control: public, max-age=31536000, immutable`).
  - **Edge Cache & Rate Limit**: Cloudflare **KV** (cache API công khai, tự xóa cache ngay khi Admin cập nhật dữ liệu).
- **Môi trường Preview / Local Dev (AI Studio)**:
  - Chạy Express (`server.ts` trên cổng `3000` kèm `vite.middlewares`) cung cấp **đúng cùng hợp đồng API `/api/cf/*`** bằng kho lưu trữ local bền vững (`.data/cf-d1-local.json`) để bản xem trước chạy mượt 100% không cần phụ thuộc dịch vụ bên ngoài.

---

## 2. Xác thực & Phân quyền (Giữ Đăng nhập Gmail)
- **Frontend**: Dùng **Firebase Authentication (Google / Gmail Sign-In Popup)** cho cả Khách hàng và Ban Quản trị. Không dùng Firestore làm database chính để tránh lỗi chặn quyền/phí đọc ghi.
- **Backend / Cloudflare Edge (`cloudflare/authEdge.ts`)**:
  - Xác thực `Authorization: Bearer <firebase_id_token>` bằng Web Crypto API (`RS256`) đối chiếu trực tiếp Google JWKS (`securetoken@system.gserviceaccount.com`), kiểm tra `iss`, `aud`, `exp`, `email_verified === true`.
  - Phân tầng quyền (RBAC) đa cấp (`superadmin`, `admin`, `staff`, `guest`) lưu trong bảng D1 `staff_roles` + danh sách SuperAdmin khởi tạo.
  - Luôn gắn header `Cross-Origin-Opener-Policy: same-origin-allow-popups` để pop-up đăng nhập Gmail hoạt động ổn định.

---

## 3. Tiêu chuẩn An toàn, Hiệu năng & Chống Crash
- **Truy vấn SQL an toàn**: 100% câu lệnh D1 dùng `.prepare(...).bind(...)`, tuyệt đối không nối chuỗi biến người dùng vào SQL; bảng/cột khôi phục phải nằm trong allowlist cứng.
- **Tách biệt dữ liệu công khai & cá nhân (PII)**: Endpoint công khai (`/api/cf/bootstrap`) chỉ trả dữ liệu công khai; mọi dữ liệu khách hàng, đơn hàng, nhân sự, nhật ký phải qua xác thực Gmail và kiểm tra đúng cấp quyền.
- **Không lưu khóa bí mật trong mã nguồn**: Mọi khóa (`GEMINI_API_KEY`, `CF_BACKUP_TOKEN`, webhook secrets) chỉ khai báo tên biến rỗng trong `.env.example` và cấu hình qua `wrangler secret put` / Secrets của nền tảng; tuyệt đối không tạo ô nhập API key trên giao diện web.
- **Tối ưu Media**: Tự động nén ảnh WebP (< 300KB) ở trình duyệt trước khi đẩy lên R2; kiểm tra MIME & dung lượng ở server; chặn path traversal (`..`) và chặn truy cập công khai thư mục `backups/`.
- **Chịu lỗi êm ái (Graceful Fallback)**: Mọi dữ liệu giao diện công khai có dữ liệu dự phòng mặc định, không để lỗi mạng hay lỗi phân quyền làm trắng trang (`ErrorBoundary` luôn có nút khôi phục nhanh).

---

## 4. Tự động hóa Backup Code (GitHub) & Backup Database (D1 → R2 + GitHub)
Khởi tạo sẵn ngay từ đầu:
1. **Cloudflare Cron Trigger** (`[triggers] crons = ["0 20 * * *"]` = 03:00 sáng VN): Tự động xuất toàn bộ các bảng D1 sang tệp JSON snapshot lưu vào Cloudflare R2 (`backups/db/...`), giữ tối đa 30 bản gần nhất.
2. **GitHub Actions CI/CD** (`.github/workflows/deploy-cloudflare.yml`): Khi `push` lên `main` tự động chạy `npm run lint` → `npm run build` → `wrangler d1 migrations apply --remote` → `wrangler deploy`.
3. **GitHub Actions Daily Backup** (`.github/workflows/backup-database-daily.yml`): Tự động chạy `wrangler d1 export --remote` hằng đêm và lưu tệp `.sql` trên GitHub Artifacts (giữ 30 ngày) + gọi API tạo bản sao lưu R2.
4. **Cổng Quản trị Cloudflare & Backup** (chỉ Admin/SuperAdmin):
   - Xem trạng thái D1 / R2 / KV / Gmail Auth.
   - Tạo snapshot 1 chạm, tải về máy dạng `.json` hoặc `.sql` (nạp thẳng vào D1).
   - Khôi phục dữ liệu từ snapshot hoặc file `.json` (chỉ riêng `superadmin`, tự động backup an toàn trước khi ghi đè).
   - Sẵn danh sách lệnh `wrangler` sao chép nhanh (kèm `CLOUDFLARE_DEPLOY.md`).

---

## 5. Cách AI Thực thi Khi Nhận Yêu cầu Dự án Mới
Khi người dùng gửi yêu cầu xây dựng một ứng dụng kèm tệp quy chuẩn này:
1. Thiết kế bộ bảng D1 (`0001_initial_schema.sql` + `seed.sql`) phù hợp nghiệp vụ mới.
2. Tạo đầy đủ lớp Cloudflare Edge (`wrangler.toml`, `cloudflare/authEdge.ts`, `cloudflare/worker.ts`) song song với bản mirror dev trong `server.ts`.
3. Tích hợp đăng nhập Gmail (Firebase Auth), tối ưu WebP → R2, trang Quản trị có tab **Cloudflare & Backup**, và 2 tệp GitHub Actions.
4. Kiểm tra biên dịch (`build`) và kiểu dữ liệu (`tsc --noEmit`) đạt 0 lỗi trước khi bàn giao.
