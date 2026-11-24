# Hướng dẫn triển khai Repokit lên Cloudflare Pages

Dự án đã được chuẩn hóa để chạy mượt mà trên **Cloudflare Pages + Pages Functions** (`functions/api/clone.ts` và `functions/api/refine.ts`), không phụ thuộc Express hay Node `fs`/`dns` khi chạy ở edge.

## 1. Cấu hình trên Cloudflare Dashboard (GitHub / GitLab)
- **Framework preset**: `Vite`
- **Build command**: `npm run build`
- **Build output directory**: `dist`
- **Node.js version**: Tự động nhận `.node-version` (`22`)
- **Compatibility flags**: Đã khai báo sẵn `nodejs_compat` trong `wrangler.toml`

## 2. Cấu hình Biến môi trường (Secrets)
Vào **Settings > Environment variables** trên Cloudflare Pages và thêm:
- `GEMINI_API_KEY`: API key Gemini của bạn (đánh dấu **Encrypt / Secret** cho cả Production và Preview).

## 3. Triển khai bằng Wrangler CLI (Tùy chọn)
```bash
npm install
npm run build
npx wrangler pages deploy dist
```
