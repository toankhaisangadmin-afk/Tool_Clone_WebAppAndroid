import type { CloneFile, CloneProject } from '../src/types/clone.ts';

export interface BlueprintScaffoldOptions {
  slug: string;
  title: string;
  subtitle: string;
  superadminEmail: string;
  firebaseProjectId?: string;
  primaryColor?: string;
  catalogItems?: Array<{ title: string; description: string; meta?: string }>;
}

function sanitizeSlug(raw: string): string {
  const clean = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return clean || 'cf-aistudio-app';
}

function escapeSqlText(val: string): string {
  return val.replace(/'/g, "''");
}

function escapeHtmlAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const CLOUDFLARE_AI_BLUEPRINT_DOC = `# QUY CHUẨN KIẾN TRÚC CLOUDFLARE FULL-STACK + GMAIL AUTH (AI STUDIO BLUEPRINT)

> **Hướng dẫn cho AI khi khởi tạo dự án mới**: Đọc toàn bộ quy chuẩn dưới đây trước khi viết mã nguồn. Mọi thiết kế database, API, media, xác thực và CI/CD phải tuân thủ kiến trúc này ngay từ lượt đầu tiên.

---

## 1. Kiến trúc Hạ tầng Mục tiêu (Cloudflare-Native + Dev Parity)
- **Môi trường Production (Cloudflare)**:
  - **Frontend + Edge API**: Cloudflare Workers with Static Assets (\`wrangler.toml\`, \`not_found_handling = "single-page-application"\`, \`run_worker_first = ["/api/*", "/media/*"]\`, \`[placement] mode = "smart"\`).
  - **Database**: Cloudflare **D1** (SQLite tại Edge) với migration chuẩn đặt tại \`cloudflare/d1/migrations/0001_initial_schema.sql\` và \`cloudflare/d1/seed.sql\`.
  - **Media & Kho Backup**: Cloudflare **R2** (0đ phí băng thông, phục vụ qua \`/media/*\` với \`ETag\`, \`304\`, \`Cache-Control: public, max-age=31536000, immutable\`).
  - **Edge Cache & Rate Limit**: Cloudflare **KV** (cache API công khai, tự xóa cache ngay khi Admin cập nhật dữ liệu).
- **Môi trường Preview / Local Dev (AI Studio)**:
  - Chạy Express (\`server.ts\` trên cổng \`3000\` kèm \`vite.middlewares\`) cung cấp **đúng cùng hợp đồng API \`/api/cf/*\`** bằng kho lưu trữ local bền vững (\`.data/cf-d1-local.json\`) để bản xem trước chạy mượt 100% không cần phụ thuộc dịch vụ bên ngoài.

---

## 2. Xác thực & Phân quyền (Giữ Đăng nhập Gmail)
- **Frontend**: Dùng **Firebase Authentication (Google / Gmail Sign-In Popup)** cho cả Khách hàng và Ban Quản trị. Không dùng Firestore làm database chính để tránh lỗi chặn quyền/phí đọc ghi.
- **Backend / Cloudflare Edge (\`cloudflare/authEdge.ts\`)**:
  - Xác thực \`Authorization: Bearer <firebase_id_token>\` bằng Web Crypto API (\`RS256\`) đối chiếu trực tiếp Google JWKS (\`securetoken@system.gserviceaccount.com\`), kiểm tra \`iss\`, \`aud\`, \`exp\`, \`email_verified === true\`.
  - Phân tầng quyền (RBAC) đa cấp (\`superadmin\`, \`admin\`, \`staff\`, \`guest\`) lưu trong bảng D1 \`staff_roles\` + danh sách SuperAdmin khởi tạo.
  - Luôn gắn header \`Cross-Origin-Opener-Policy: same-origin-allow-popups\` để pop-up đăng nhập Gmail hoạt động ổn định.

---

## 3. Tiêu chuẩn An toàn, Hiệu năng & Chống Crash
- **Truy vấn SQL an toàn**: 100% câu lệnh D1 dùng \`.prepare(...).bind(...)\`, tuyệt đối không nối chuỗi biến người dùng vào SQL; bảng/cột khôi phục phải nằm trong allowlist cứng.
- **Tách biệt dữ liệu công khai & cá nhân (PII)**: Endpoint công khai (\`/api/cf/bootstrap\`) chỉ trả dữ liệu công khai; mọi dữ liệu khách hàng, đơn hàng, nhân sự, nhật ký phải qua xác thực Gmail và kiểm tra đúng cấp quyền.
- **Không lưu khóa bí mật trong mã nguồn**: Mọi khóa (\`GEMINI_API_KEY\`, \`CF_BACKUP_TOKEN\`, webhook secrets) chỉ khai báo tên biến rỗng trong \`.env.example\` và cấu hình qua \`wrangler secret put\` / Secrets của nền tảng; tuyệt đối không tạo ô nhập API key trên giao diện web.
- **Tối ưu Media**: Tự động nén ảnh WebP (< 300KB) ở trình duyệt trước khi đẩy lên R2; kiểm tra MIME & dung lượng ở server; chặn path traversal (\`..\`) và chặn truy cập công khai thư mục \`backups/\`.
- **Chịu lỗi êm ái (Graceful Fallback)**: Mọi dữ liệu giao diện công khai có dữ liệu dự phòng mặc định, không để lỗi mạng hay lỗi phân quyền làm trắng trang (\`ErrorBoundary\` luôn có nút khôi phục nhanh).

---

## 4. Tự động hóa Backup Code (GitHub) & Backup Database (D1 → R2 + GitHub)
1. **Cloudflare Cron Trigger** (\`[triggers] crons = ["0 20 * * *"]\` = 03:00 sáng VN): Tự động xuất toàn bộ các bảng D1 sang tệp JSON snapshot lưu vào Cloudflare R2 (\`backups/db/...\`), giữ tối đa 30 bản gần nhất.
2. **GitHub Actions CI/CD** (\`.github/workflows/deploy-cloudflare.yml\`): Khi \`push\` lên \`main\` tự động chạy \`npm run lint\` → \`npm run build\` → \`wrangler d1 migrations apply --remote\` → \`wrangler deploy\`.
3. **GitHub Actions Daily Backup** (\`.github/workflows/backup-database-daily.yml\`): Tự động chạy \`wrangler d1 export --remote\` hằng đêm và lưu tệp \`.sql\` trên GitHub Artifacts (giữ 30 ngày) + gọi API tạo bản sao lưu R2.
4. **Cổng Quản trị Cloudflare & Backup** (chỉ Admin/SuperAdmin):
   - Xem trạng thái D1 / R2 / KV / Gmail Auth.
   - Tạo snapshot 1 chạm, tải về máy dạng \`.json\` hoặc \`.sql\` (nạp thẳng vào D1).
   - Khôi phục dữ liệu từ snapshot hoặc file \`.json\` (chỉ riêng \`superadmin\`, tự động backup an toàn trước khi ghi đè).
   - Sẵn danh sách lệnh \`wrangler\` sao chép nhanh (kèm \`CLOUDFLARE_DEPLOY.md\`).
`;

export function buildReadmeMd(opts: BlueprintScaffoldOptions): string {
  const slug = sanitizeSlug(opts.slug);
  return `# ${opts.title}

> Gói khung ứng dụng web Full-Stack chuẩn **AI Studio + Cloudflare Workers (D1 · R2 · KV) + Gmail Auth**, đóng gói sẵn để nạp trực tiếp vào Google AI Studio hoặc triển khai lên Cloudflare.

## 1. Cấu trúc thư mục

\`\`\`text
.
├── README.md                                  # Hướng dẫn nhanh (tệp này)
├── CLOUDFLARE_DEPLOY.md                       # Hướng dẫn chi tiết lệnh Wrangler & GitHub CI/CD
├── AI_STUDIO_BLUEPRINT.md                     # Quy chuẩn kiến trúc Cloudflare Full-Stack + Gmail Auth
├── wrangler.toml                              # Cấu hình Workers Static Assets + D1 + R2 + KV + Cron
├── server.ts                                  # Express Dev/Preview Parity (/api/cf/* + .data/cf-d1-local.json)
├── cloudflare/
│   ├── worker.ts                              # Edge Worker API, /media/* R2 proxy & Cron Backup 03:00 VN
│   ├── authEdge.ts                            # Xác thực Firebase ID Token (RS256 JWKS) & RBAC D1
│   └── d1/
│       ├── migrations/0001_initial_schema.sql # Schema chuẩn D1 SQLite
│       └── seed.sql                           # Dữ liệu mẫu & SuperAdmin mặc định
├── .github/workflows/
│   ├── deploy-cloudflare.yml                  # CI/CD tự động build, migrate D1 và deploy Worker
│   └── backup-database-daily.yml              # Tự động export D1 .sql & snapshot R2 mỗi đêm
├── src/
│   ├── App.tsx                                # Giao diện chính + Tab Quản trị Cloudflare & Backup
│   ├── components/
│   │   ├── CloudflareBackupAdminTab.tsx       # Cổng quản trị D1/R2/KV, Snapshot, Export .json/.sql, Restore
│   │   └── ErrorBoundary.tsx                  # Bẫy lỗi an toàn, nút khôi phục nhanh không trắng trang
│   └── lib/
│       ├── firebaseAuth.ts                    # Đăng nhập Gmail (Firebase Auth Popup)
│       └── webpCompressor.ts                  # Nén ảnh WebP < 300KB tại trình duyệt trước khi upload R2
├── .env.example                               # Khai báo tên biến môi trường (không chứa khóa bí mật)
├── metadata.json                              # Cấu hình AI Studio Build
└── package.json                               # Scripts dev / build / start / lint
\`\`\`

## 2. Cài đặt & Chạy trong Google AI Studio (hoặc máy cá nhân)

1. Giải nén gói \`.zip\` và đưa toàn bộ tệp ở thư mục gốc vào dự án AI Studio mới (hoặc mở thư mục trên máy).
2. Sao chép tệp \`.env.example\` thành \`.env\` (nếu chạy local) hoặc thêm vào **Settings → Secrets / Environment Variables** của AI Studio:
   - \`VITE_FIREBASE_API_KEY\`, \`VITE_FIREBASE_AUTH_DOMAIN\`, \`VITE_FIREBASE_PROJECT_ID\` (hoặc tạo tệp \`firebase-applet-config.json\`).
   - \`FIREBASE_PROJECT_ID\` (dùng cho backend xác thực token).
3. Chạy lệnh:

\`\`\`bash
npm install
npm run dev
\`\`\`

Ứng dụng chạy tại \`http://localhost:3000\` với đầy đủ API \`/api/cf/*\`, lưu dữ liệu bền vững tại \`.data/cf-d1-local.json\` và media tại \`.data/cf-r2-local/\` mà không cần cấu hình D1/R2 trước.

## 3. Kiểm tra trước khi Publish / Deploy

\`\`\`bash
npm run lint
npm run build
\`\`\`

## 4. Triển khai lên Cloudflare Workers + D1 + R2 + KV

Xem hướng dẫn từng bước và bộ lệnh copy-paste trong tệp **\`CLOUDFLARE_DEPLOY.md\`**.
`;
}

export function buildCloudflareDeployMd(opts: BlueprintScaffoldOptions): string {
  const slug = sanitizeSlug(opts.slug);
  return `# Hướng dẫn Triển khai Cloudflare Workers + D1 + R2 + KV (\`${slug}\`)

Tài liệu này hướng dẫn cài đặt đầy đủ hạ tầng Production theo chuẩn \`AI_STUDIO_BLUEPRINT.md\`.

---

## Bước 1. Cài đặt & Đăng nhập Wrangler

\`\`\`bash
npm install
npx wrangler login
\`\`\`

## Bước 2. Khởi tạo Cloudflare D1 (Database SQLite tại Edge)

\`\`\`bash
npx wrangler d1 create ${slug}-db
\`\`\`

Sao chép \`database_id\` trả về và dán vào mục \`[[d1_databases]]\` trong tệp \`wrangler.toml\`. Sau đó chạy migration và dữ liệu mẫu:

\`\`\`bash
npx wrangler d1 migrations apply ${slug}-db --remote
npx wrangler d1 execute ${slug}-db --remote --file=cloudflare/d1/seed.sql
\`\`\`

## Bước 3. Khởi tạo Cloudflare R2 (Media & Kho Backup)

\`\`\`bash
npx wrangler r2 bucket create ${slug}-media
\`\`\`

*(Kiểm tra \`bucket_name = "${slug}-media"\` trong \`wrangler.toml\` khớp tên vừa tạo).*

## Bước 4. Khởi tạo Cloudflare KV (Edge Cache cho \`/api/cf/bootstrap\`)

\`\`\`bash
npx wrangler kv namespace create PUBLIC_CACHE
\`\`\`

Sao chép \`id\` trả về và dán vào mục \`[[kv_namespaces]]\` trong tệp \`wrangler.toml\`.

## Bước 5. Cấu hình Secrets Runtime & Firebase Auth

1. Trên Firebase Console (\`Authentication → Settings → Authorized domains\`), thêm tên miền \`*.workers.dev\` hoặc tên miền riêng của bạn để đăng nhập Gmail hoạt động bình thường.
2. Thiết lập biến bảo mật cho Worker (tuyệt đối không ghi vào mã nguồn):

\`\`\`bash
npx wrangler secret put FIREBASE_PROJECT_ID
npx wrangler secret put CF_BACKUP_TOKEN
\`\`\`

> Gợi ý: \`SUPERADMIN_EMAILS\` mặc định trong \`wrangler.toml\` là \`${opts.superadminEmail}\`. Bạn có thể thêm nhiều email ngăn cách bằng dấu phẩy.

## Bước 6. Build & Deploy lên Cloudflare

\`\`\`bash
npm run lint
npm run build
npx wrangler deploy
\`\`\`

## Bước 7. Bật GitHub Actions CI/CD & Backup Database Hằng Đêm

Trong GitHub Repository → **Settings → Secrets and variables → Actions**, thêm:
- \`CLOUDFLARE_API_TOKEN\`: Token có quyền Workers Scripts, D1, R2, KV.
- \`CLOUDFLARE_ACCOUNT_ID\`: Account ID trên Cloudflare Dashboard.
- \`CF_BACKUP_TOKEN\`: Khớp với secret đã đặt ở Bước 5.
- \`PRODUCTION_APP_URL\`: URL Worker sau khi deploy (ví dụ \`https://${slug}.<subdomain>.workers.dev\`).

Kể từ đó:
- Mọi lần \`push\` lên nhánh \`main\` sẽ tự động chạy \`deploy-cloudflare.yml\`.
- Lúc 03:00 sáng (giờ VN, \`0 20 * * *\`), Worker Cron Trigger tự động xuất snapshot JSON toàn bộ bảng D1 vào R2 \`backups/db/\` (giữ 30 bản mới nhất), đồng thời \`backup-database-daily.yml\` lưu thêm bản \`.sql\` trên GitHub Artifacts.
`;
}

export function buildCloudflareBlueprintSupportFiles(
  opts: BlueprintScaffoldOptions
): CloneFile[] {
  const slug = sanitizeSlug(opts.slug);
  const superadmin = (opts.superadminEmail || 'toankhaisangadmin@gmail.com').trim().toLowerCase();
  const firebaseProj = (opts.firebaseProjectId || '').trim();
  const primaryColor =
    opts.primaryColor && /^#[0-9a-fA-F]{6}$/.test(opts.primaryColor)
      ? opts.primaryColor
      : '#2563EB';
  const catalog =
    opts.catalogItems && opts.catalogItems.length > 0
      ? opts.catalogItems.slice(0, 8)
      : [
          {
            title: 'Cloudflare D1 Edge SQL',
            description:
              'Cơ sở dữ liệu SQLite phân tán với truy vấn tham số hóa .prepare().bind() và migration tự động.',
            meta: 'D1 · SQLite',
          },
          {
            title: 'Cloudflare R2 Media & Backup',
            description:
              'Lưu trữ ảnh WebP (< 300KB) không tốn phí băng thông qua /media/* với ETag 304 và kho snapshot backups/db/.',
            meta: 'R2 · 0đ Egress',
          },
          {
            title: 'Cloudflare KV Public Cache',
            description:
              'Tăng tốc endpoint công khai /api/cf/bootstrap và tự động xóa cache ngay khi Admin cập nhật.',
            meta: 'KV · Edge Cache',
          },
          {
            title: 'Gmail Auth + RBAC Đa Cấp',
            description:
              'Đăng nhập Google Popup và xác thực JWT RS256 bằng Web Crypto đối chiếu Google JWKS.',
            meta: 'RS256 · RBAC',
          },
        ];

  const seedCatalogSql = catalog
    .map((item, idx) => {
      const id = `item-${idx + 1}`;
      return `INSERT OR IGNORE INTO catalog_items (id, title, subtitle, category, description, price_or_meta, is_public, sort_order, created_at, updated_at)
VALUES ('${id}', '${escapeSqlText(item.title.slice(0, 120))}', '', 'Nổi bật', '${escapeSqlText(item.description.slice(0, 400))}', '${escapeSqlText((item.meta || 'Module').slice(0, 60))}', 1, ${idx + 1}, datetime('now'), datetime('now'));`;
    })
    .join('\n\n');

  const seedJsonLiteral = JSON.stringify(
    catalog.map((item, idx) => ({
      id: `item-${idx + 1}`,
      title: item.title,
      subtitle: '',
      category: 'Nổi bật',
      description: item.description,
      image_key: '',
      price_or_meta: item.meta || 'Module',
      is_public: 1,
      sort_order: idx + 1,
    })),
    null,
    2
  );

  return [
    {
      path: 'README.md',
      language: 'markdown',
      content: buildReadmeMd(opts),
    },
    {
      path: 'CLOUDFLARE_DEPLOY.md',
      language: 'markdown',
      content: buildCloudflareDeployMd(opts),
    },
    {
      path: 'AI_STUDIO_BLUEPRINT.md',
      language: 'markdown',
      content: CLOUDFLARE_AI_BLUEPRINT_DOC,
    },
    {
      path: '.env.example',
      language: 'plaintext',
      content: `# Chỉ khai báo tên biến môi trường rỗng — KHÔNG lưu khóa bí mật vào Git
PORT=3000
NODE_ENV=development

# Firebase Authentication (Gmail Sign-In)
FIREBASE_PROJECT_ID=
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_PROJECT_ID=
VITE_FIREBASE_APP_ID=

# Cloudflare & Backup Automation
SUPERADMIN_EMAILS=${superadmin}
CF_BACKUP_TOKEN=
GEMINI_API_KEY=
`,
    },
    {
      path: '.gitignore',
      language: 'plaintext',
      content: `node_modules
dist
.data
.wrangler
.env
.env.local
`,
    },
    {
      path: '.node-version',
      language: 'plaintext',
      content: '22\n',
    },
    {
      path: 'wrangler.toml',
      language: 'toml',
      content: `name = "${slug}"
main = "cloudflare/worker.ts"
compatibility_date = "2025-03-01"
compatibility_flags = ["nodejs_compat"]
keep_vars = true

[placement]
mode = "smart"

[build]
command = "npm run build"

[assets]
directory = "dist"
binding = "ASSETS"
not_found_handling = "single-page-application"
run_worker_first = ["/api/*", "/media/*"]

[triggers]
# 03:00 sáng giờ Việt Nam (UTC+7) mỗi ngày
crons = ["0 20 * * *"]

[vars]
SUPERADMIN_EMAILS = "${superadmin}"
FIREBASE_PROJECT_ID = "${firebaseProj}"

[[d1_databases]]
binding = "DB"
database_name = "${slug}-db"
database_id = "REPLACE_WITH_YOUR_D1_DATABASE_ID"
migrations_dir = "cloudflare/d1/migrations"

[[r2_buckets]]
binding = "MEDIA_BUCKET"
bucket_name = "${slug}-media"

[[kv_namespaces]]
binding = "PUBLIC_CACHE"
id = "REPLACE_WITH_YOUR_KV_NAMESPACE_ID"
`,
    },
    {
      path: 'cloudflare/d1/migrations/0001_initial_schema.sql',
      language: 'sql',
      content: `-- Cloudflare D1 Initial Schema (0001_initial_schema.sql)
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS catalog_items (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  subtitle TEXT DEFAULT '',
  category TEXT DEFAULT 'Chung',
  description TEXT DEFAULT '',
  image_key TEXT DEFAULT '',
  price_or_meta TEXT DEFAULT '',
  is_public INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS staff_roles (
  email TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('superadmin', 'admin', 'staff', 'guest')),
  display_name TEXT DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS service_requests (
  id TEXT PRIMARY KEY,
  user_uid TEXT NOT NULL,
  user_email TEXT NOT NULL,
  customer_name TEXT DEFAULT '',
  note TEXT DEFAULT '',
  payload_json TEXT DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  target_table TEXT DEFAULT '',
  detail TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS backup_snapshots (
  id TEXT PRIMARY KEY,
  r2_key TEXT NOT NULL,
  created_by TEXT NOT NULL,
  row_counts_json TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_catalog_public ON catalog_items (is_public, sort_order);
CREATE INDEX IF NOT EXISTS idx_requests_uid ON service_requests (user_uid, created_at);
CREATE INDEX IF NOT EXISTS idx_backups_created ON backup_snapshots (created_at);
`,
    },
    {
      path: 'cloudflare/d1/seed.sql',
      language: 'sql',
      content: `-- Seed dữ liệu ban đầu cho D1
INSERT OR IGNORE INTO app_settings (key, value, updated_at)
VALUES
  ('site_title', '${escapeSqlText(opts.title)}', datetime('now')),
  ('site_subtitle', '${escapeSqlText(opts.subtitle)}', datetime('now')),
  ('primary_color', '${primaryColor}', datetime('now'));

INSERT OR IGNORE INTO staff_roles (email, role, display_name, active, created_at, updated_at)
VALUES ('${escapeSqlText(superadmin)}', 'superadmin', 'SuperAdmin', 1, datetime('now'), datetime('now'));

${seedCatalogSql}
`,
    },
    {
      path: 'cloudflare/authEdge.ts',
      language: 'typescript',
      content: `export type StaffRole = 'superadmin' | 'admin' | 'staff' | 'guest';

export interface VerifiedEdgeUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  role: StaffRole;
}

interface GoogleJwk {
  kid: string;
  kty: string;
  alg?: string;
  use?: string;
  n: string;
  e: string;
}

const GOOGLE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let cachedJwks: { keys: GoogleJwk[]; expiresAt: number } | null = null;

function base64UrlToUint8Array(input: string): Uint8Array {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLen);
  const raw = atob(padded);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    bytes[i] = raw.charCodeAt(i);
  }
  return bytes;
}

function decodeJwtPart<T>(part: string): T {
  const bytes = base64UrlToUint8Array(part);
  return JSON.parse(new TextDecoder('utf-8').decode(bytes)) as T;
}

async function fetchGoogleJwks(): Promise<GoogleJwk[]> {
  if (cachedJwks && Date.now() < cachedJwks.expiresAt) {
    return cachedJwks.keys;
  }
  const res = await fetch(GOOGLE_JWKS_URL, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error('Không thể tải Google JWKS để xác thực token.');
  }
  const payload = (await res.json()) as { keys?: GoogleJwk[] };
  const keys = payload.keys || [];
  cachedJwks = { keys, expiresAt: Date.now() + 30 * 60 * 1000 };
  return keys;
}

export async function verifyFirebaseBearerToken(
  authHeader: string | null,
  firebaseProjectId: string
): Promise<Omit<VerifiedEdgeUser, 'role'>> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new Error('UNAUTHORIZED: Thiếu Bearer token đăng nhập Gmail.');
  }
  const token = authHeader.slice(7).trim();
  const segments = token.split('.');
  if (segments.length !== 3) {
    throw new Error('UNAUTHORIZED: Định dạng Firebase ID token không hợp lệ.');
  }

  const [headerPart, payloadPart, sigPart] = segments;
  const header = decodeJwtPart<{ alg?: string; kid?: string }>(headerPart);
  const claims = decodeJwtPart<{
    iss?: string;
    aud?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
  }>(payloadPart);

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('UNAUTHORIZED: Thuật toán JWT phải là RS256.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!claims.exp || claims.exp <= nowSec) {
    throw new Error('UNAUTHORIZED: Phiên đăng nhập Gmail đã hết hạn.');
  }
  if (!claims.iat || claims.iat > nowSec + 300) {
    throw new Error('UNAUTHORIZED: Thời gian phát hành token không hợp lệ.');
  }

  if (firebaseProjectId) {
    const expectedIss = \`https://securetoken.google.com/\${firebaseProjectId}\`;
    if (claims.iss !== expectedIss || claims.aud !== firebaseProjectId) {
      throw new Error('UNAUTHORIZED: Token không thuộc dự án Firebase được cấu hình.');
    }
  }

  if (!claims.sub || !claims.email || claims.email_verified !== true) {
    throw new Error('UNAUTHORIZED: Tài khoản Gmail chưa được xác minh email.');
  }

  const keys = await fetchGoogleJwks();
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    throw new Error('UNAUTHORIZED: Không tìm thấy khóa công khai Google phù hợp.');
  }

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );

  const signingInput = new TextEncoder().encode(\`\${headerPart}.\${payloadPart}\`);
  const signature = base64UrlToUint8Array(sigPart);
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    signature as unknown as BufferSource,
    signingInput as unknown as BufferSource
  );
  if (!valid) {
    throw new Error('UNAUTHORIZED: Chữ ký phiên đăng nhập Gmail không hợp lệ.');
  }

  return {
    uid: claims.sub,
    email: claims.email.trim().toLowerCase(),
    emailVerified: true,
    name: claims.name,
  };
}

export function parseSuperadminList(raw?: string): Set<string> {
  return new Set(
    (raw || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
}

export function hasAdminPrivileges(role: StaffRole): boolean {
  return role === 'superadmin' || role === 'admin';
}

export const RESTORE_TABLE_ALLOWLIST: Readonly<Record<string, readonly string[]>> = {
  app_settings: ['key', 'value', 'updated_at'],
  catalog_items: [
    'id',
    'title',
    'subtitle',
    'category',
    'description',
    'image_key',
    'price_or_meta',
    'is_public',
    'sort_order',
    'created_at',
    'updated_at',
  ],
  staff_roles: ['email', 'role', 'display_name', 'active', 'created_at', 'updated_at'],
  service_requests: [
    'id',
    'user_uid',
    'user_email',
    'customer_name',
    'note',
    'payload_json',
    'status',
    'created_at',
    'updated_at',
  ],
  audit_logs: ['id', 'actor_email', 'action', 'target_table', 'detail', 'created_at'],
};
`,
    },
    {
      path: 'cloudflare/worker.ts',
      language: 'typescript',
      content: `import {
  hasAdminPrivileges,
  parseSuperadminList,
  RESTORE_TABLE_ALLOWLIST,
  verifyFirebaseBearerToken,
  type StaffRole,
  type VerifiedEdgeUser,
} from './authEdge.ts';

interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ success: boolean }>;
}

interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch(statements: D1PreparedStatementLike[]): Promise<unknown[]>;
}

interface R2ObjectLike {
  body: ReadableStream | null;
  httpEtag?: string;
  size?: number;
  httpMetadata?: { contentType?: string };
  text(): Promise<string>;
}

interface R2BucketLike {
  get(key: string): Promise<R2ObjectLike | null>;
  put(
    key: string,
    value: ArrayBuffer | ArrayBufferView | string | ReadableStream,
    options?: { httpMetadata?: { contentType?: string } }
  ): Promise<unknown>;
  delete(keys: string | string[]): Promise<void>;
  list(options?: { prefix?: string }): Promise<{ objects: Array<{ key: string; size: number }> }>;
}

interface KvNamespaceLike {
  get(key: string, type?: 'text' | 'json'): Promise<unknown>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface CfEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
  DB?: D1DatabaseLike;
  MEDIA_BUCKET?: R2BucketLike;
  PUBLIC_CACHE?: KvNamespaceLike;
  FIREBASE_PROJECT_ID?: string;
  SUPERADMIN_EMAILS?: string;
  CF_BACKUP_TOKEN?: string;
}

const BOOTSTRAP_CACHE_KEY = 'cf:public:bootstrap:v1';
const MAX_BACKUPS_TO_KEEP = 30;
const ALLOWED_IMAGE_MIME = new Set(['image/webp', 'image/png', 'image/jpeg']);

function jsonResponse(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

async function resolveAuthenticatedUser(request: Request, env: CfEnv): Promise<VerifiedEdgeUser> {
  const verified = await verifyFirebaseBearerToken(
    request.headers.get('Authorization'),
    (env.FIREBASE_PROJECT_ID || '').trim()
  );

  const superadmins = parseSuperadminList(env.SUPERADMIN_EMAILS);
  let role: StaffRole = superadmins.has(verified.email) ? 'superadmin' : 'guest';

  if (env.DB && role !== 'superadmin') {
    const row = await env.DB.prepare(
      'SELECT role, active FROM staff_roles WHERE email = ? LIMIT 1'
    )
      .bind(verified.email)
      .first<{ role: StaffRole; active: number }>();

    if (row && row.active === 1) {
      role = row.role;
    }
  }

  return { ...verified, role };
}

async function writeAuditLog(
  db: D1DatabaseLike | undefined,
  actorEmail: string,
  action: string,
  targetTable: string,
  detail: string
): Promise<void> {
  if (!db) return;
  await db
    .prepare(
      'INSERT INTO audit_logs (id, actor_email, action, target_table, detail, created_at) VALUES (?, ?, ?, ?, ?, datetime(\\'now\\'))'
    )
    .bind(\`log_\${Date.now()}_\${Math.random().toString(36).slice(2, 7)}\`, actorEmail, action, targetTable, detail.slice(0, 400))
    .run()
    .catch(() => {});
}

function sqlLiteral(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : '0';
  return \`'\${String(val).replace(/'/g, "''")}'\`;
}

async function createBackupSnapshot(
  env: CfEnv,
  createdBy: string
): Promise<{ id: string; r2Key: string; sizeBytes: number; rowCounts: Record<string, number> }> {
  if (!env.DB) {
    throw new Error('D1 binding (DB) chưa được cấu hình.');
  }

  const tablesData: Record<string, Record<string, unknown>[]> = {};
  const rowCounts: Record<string, number> = {};

  for (const tableName of Object.keys(RESTORE_TABLE_ALLOWLIST)) {
    const res = await env.DB.prepare(\`SELECT * FROM \${tableName}\`).all();
    tablesData[tableName] = res.results || [];
    rowCounts[tableName] = tablesData[tableName].length;
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const id = \`snap_\${Date.now()}_\${Math.random().toString(36).slice(2, 6)}\`;
  const r2Key = \`backups/db/\${stamp}_\${id}.json\`;
  const jsonBody = JSON.stringify(
    {
      schemaVersion: '1.0',
      snapshotId: id,
      createdAt: new Date().toISOString(),
      createdBy,
      rowCounts,
      tables: tablesData,
    },
    null,
    2
  );
  const sizeBytes = new TextEncoder().encode(jsonBody).byteLength;

  if (env.MEDIA_BUCKET) {
    await env.MEDIA_BUCKET.put(r2Key, jsonBody, {
      httpMetadata: { contentType: 'application/json; charset=utf-8' },
    });

    // Giữ tối đa 30 bản snapshot gần nhất trên R2
    const listed = await env.MEDIA_BUCKET.list({ prefix: 'backups/db/' });
    const sortedKeys = listed.objects.map((o) => o.key).sort();
    if (sortedKeys.length > MAX_BACKUPS_TO_KEEP) {
      const toDelete = sortedKeys.slice(0, sortedKeys.length - MAX_BACKUPS_TO_KEEP);
      await env.MEDIA_BUCKET.delete(toDelete);
    }
  }

  await env.DB.prepare(
    'INSERT INTO backup_snapshots (id, r2_key, created_by, row_counts_json, size_bytes, created_at) VALUES (?, ?, ?, ?, ?, datetime(\\'now\\'))'
  )
    .bind(id, r2Key, createdBy, JSON.stringify(rowCounts), sizeBytes)
    .run();

  return { id, r2Key, sizeBytes, rowCounts };
}

export default {
  async fetch(request: Request, env: CfEnv): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    // 1. Public Media Proxy via Cloudflare R2 (/media/*)
    if (request.method === 'GET' && pathname.startsWith('/media/')) {
      const rawKey = decodeURIComponent(pathname.slice('/media/'.length));
      if (
        !rawKey ||
        rawKey.includes('..') ||
        rawKey.includes('\\\\') ||
        rawKey.startsWith('backups/')
      ) {
        return jsonResponse({ error: 'Đường dẫn tài nguyên không hợp lệ hoặc bị cấm.' }, 403);
      }
      if (!env.MEDIA_BUCKET) {
        return jsonResponse({ error: 'R2 MEDIA_BUCKET chưa được cấu hình.' }, 404);
      }
      const obj = await env.MEDIA_BUCKET.get(\`media/\${rawKey.replace(/^media\\//, '')}\`);
      if (!obj) {
        return new Response('Not Found', { status: 404 });
      }
      const etag = obj.httpEtag || '';
      if (etag && request.headers.get('If-None-Match') === etag) {
        return new Response(null, {
          status: 304,
          headers: {
            ETag: etag,
            'Cache-Control': 'public, max-age=31536000, immutable',
          },
        });
      }
      return new Response(obj.body, {
        status: 200,
        headers: {
          'Content-Type': obj.httpMetadata?.contentType || 'image/webp',
          ETag: etag,
          'Cache-Control': 'public, max-age=31536000, immutable',
          'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
        },
      });
    }

    // 2. Health check
    if (request.method === 'GET' && pathname === '/api/cf/health') {
      return jsonResponse({
        ok: true,
        runtime: 'cloudflare-worker',
        d1Bound: Boolean(env.DB),
        r2Bound: Boolean(env.MEDIA_BUCKET),
        kvBound: Boolean(env.PUBLIC_CACHE),
        firebaseProjectConfigured: Boolean(env.FIREBASE_PROJECT_ID),
      });
    }

    // 3. Public Bootstrap (strictly non-PII, cached in KV)
    if (request.method === 'GET' && pathname === '/api/cf/bootstrap') {
      if (env.PUBLIC_CACHE) {
        const cached = await env.PUBLIC_CACHE.get(BOOTSTRAP_CACHE_KEY, 'json').catch(() => null);
        if (cached) {
          return jsonResponse(cached, 200, { 'X-Cache': 'HIT' });
        }
      }
      let settings: Array<{ key: string; value: string }> = [];
      let catalog: Record<string, unknown>[] = [];
      if (env.DB) {
        const sRes = await env.DB.prepare('SELECT key, value FROM app_settings').all<{
          key: string;
          value: string;
        }>();
        const cRes = await env.DB.prepare(
          'SELECT id, title, subtitle, category, description, image_key, price_or_meta, sort_order FROM catalog_items WHERE is_public = 1 ORDER BY sort_order ASC'
        ).all();
        settings = sRes.results || [];
        catalog = cRes.results || [];
      }
      const settingsMap = Object.fromEntries(settings.map((s) => [s.key, s.value]));
      const payload = { settings: settingsMap, catalog };
      if (env.PUBLIC_CACHE) {
        await env.PUBLIC_CACHE.put(BOOTSTRAP_CACHE_KEY, JSON.stringify(payload), {
          expirationTtl: 300,
        }).catch(() => {});
      }
      return jsonResponse(payload, 200, { 'X-Cache': 'MISS' });
    }

    // 4. Backup endpoint supporting GitHub Actions X-Backup-Token or Admin Gmail
    if (request.method === 'POST' && pathname === '/api/cf/admin/backups') {
      try {
        const tokenHeader = request.headers.get('X-Backup-Token') || '';
        let actor = 'github-actions';
        if (env.CF_BACKUP_TOKEN && tokenHeader && tokenHeader === env.CF_BACKUP_TOKEN) {
          actor = 'github-actions-cron';
        } else {
          const user = await resolveAuthenticatedUser(request, env);
          if (!hasAdminPrivileges(user.role)) {
            return jsonResponse({ error: 'Chỉ Admin hoặc SuperAdmin mới được tạo snapshot.' }, 403);
          }
          actor = user.email;
        }
        const snap = await createBackupSnapshot(env, actor);
        await writeAuditLog(env.DB, actor, 'CREATE_BACKUP', 'backup_snapshots', snap.r2Key);
        return jsonResponse({ ok: true, snapshot: snap });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Lỗi tạo snapshot.';
        return jsonResponse({ error: msg }, msg.startsWith('UNAUTHORIZED:') ? 401 : 500);
      }
    }

    // 5. Protected Routes requiring Firebase Gmail Auth
    if (pathname.startsWith('/api/cf/')) {
      try {
        const user = await resolveAuthenticatedUser(request, env);

        if (request.method === 'GET' && pathname === '/api/cf/me') {
          return jsonResponse({ user });
        }

        if (pathname === '/api/cf/requests') {
          if (!env.DB) return jsonResponse({ requests: [] });
          if (request.method === 'GET') {
            const stmt = hasAdminPrivileges(user.role)
              ? env.DB.prepare('SELECT * FROM service_requests ORDER BY created_at DESC LIMIT 100')
              : env.DB.prepare(
                  'SELECT * FROM service_requests WHERE user_uid = ? ORDER BY created_at DESC LIMIT 50'
                ).bind(user.uid);
            const res = await stmt.all();
            return jsonResponse({ requests: res.results || [] });
          }
          if (request.method === 'POST') {
            const body = (await request.json().catch(() => ({}))) as {
              customerName?: string;
              note?: string;
            };
            const id = \`req_\${Date.now()}_\${Math.random().toString(36).slice(2, 6)}\`;
            await env.DB.prepare(
              'INSERT INTO service_requests (id, user_uid, user_email, customer_name, note, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, datetime(\\'now\\'), datetime(\\'now\\'))'
            )
              .bind(
                id,
                user.uid,
                user.email,
                (body.customerName || user.name || user.email).slice(0, 120),
                (body.note || '').slice(0, 500),
                'pending'
              )
              .run();
            return jsonResponse({ ok: true, id });
          }
        }

        // Admin-only routes
        if (!hasAdminPrivileges(user.role)) {
          return jsonResponse({ error: 'Yêu cầu quyền Admin hoặc SuperAdmin.' }, 403);
        }

        if (request.method === 'GET' && pathname === '/api/cf/admin/status') {
          const tableCounts: Record<string, number> = {};
          let snapshots: Record<string, unknown>[] = [];
          if (env.DB) {
            for (const table of Object.keys(RESTORE_TABLE_ALLOWLIST)) {
              const row = await env.DB.prepare(\`SELECT COUNT(*) AS cnt FROM \${table}\`).first<{
                cnt: number;
              }>();
              tableCounts[table] = row?.cnt ?? 0;
            }
            const snaps = await env.DB.prepare(
              'SELECT * FROM backup_snapshots ORDER BY created_at DESC LIMIT 30'
            ).all();
            snapshots = snaps.results || [];
          }
          return jsonResponse({
            runtime: 'cloudflare-worker',
            bindings: {
              d1: Boolean(env.DB),
              r2: Boolean(env.MEDIA_BUCKET),
              kv: Boolean(env.PUBLIC_CACHE),
              gmailAuth: true,
            },
            tableCounts,
            snapshots,
          });
        }

        if (request.method === 'POST' && pathname === '/api/cf/admin/catalog') {
          if (!env.DB) return jsonResponse({ error: 'D1 chưa được gắn kết.' }, 500);
          const body = (await request.json().catch(() => ({}))) as {
            id?: string;
            title?: string;
            category?: string;
            description?: string;
            priceOrMeta?: string;
            imageKey?: string;
          };
          if (!body.title || !body.title.trim()) {
            return jsonResponse({ error: 'Tiêu đề mục không được để trống.' }, 400);
          }
          const id = (body.id || \`item_\${Date.now()}\`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
          await env.DB.prepare(
            \`INSERT INTO catalog_items (id, title, category, description, image_key, price_or_meta, is_public, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, 1, 10, datetime('now'), datetime('now'))
             ON CONFLICT(id) DO UPDATE SET title=excluded.title, category=excluded.category, description=excluded.description, image_key=excluded.image_key, price_or_meta=excluded.price_or_meta, updated_at=datetime('now')\`
          )
            .bind(
              id,
              body.title.trim().slice(0, 140),
              (body.category || 'Chung').trim().slice(0, 60),
              (body.description || '').trim().slice(0, 500),
              (body.imageKey || '').trim().slice(0, 160),
              (body.priceOrMeta || '').trim().slice(0, 60)
            )
            .run();

          if (env.PUBLIC_CACHE) {
            await env.PUBLIC_CACHE.delete(BOOTSTRAP_CACHE_KEY).catch(() => {});
          }
          await writeAuditLog(env.DB, user.email, 'UPSERT_CATALOG', 'catalog_items', id);
          return jsonResponse({ ok: true, id });
        }

        if (request.method === 'GET' && pathname === '/api/cf/admin/staff') {
          if (!env.DB) return jsonResponse({ staff: [] });
          const res = await env.DB.prepare('SELECT * FROM staff_roles ORDER BY role, email').all();
          return jsonResponse({ staff: res.results || [] });
        }

        if (request.method === 'POST' && pathname === '/api/cf/admin/staff') {
          if (!env.DB) return jsonResponse({ error: 'D1 chưa được gắn kết.' }, 500);
          const body = (await request.json().catch(() => ({}))) as {
            email?: string;
            role?: StaffRole;
            displayName?: string;
            active?: boolean;
          };
          const cleanEmail = (body.email || '').trim().toLowerCase();
          if (!cleanEmail.includes('@')) {
            return jsonResponse({ error: 'Email Gmail không hợp lệ.' }, 400);
          }
          const targetRole: StaffRole =
            body.role && ['superadmin', 'admin', 'staff', 'guest'].includes(body.role)
              ? body.role
              : 'staff';
          if (targetRole === 'superadmin' && user.role !== 'superadmin') {
            return jsonResponse({ error: 'Chỉ SuperAdmin mới được gán quyền SuperAdmin.' }, 403);
          }
          await env.DB.prepare(
            \`INSERT INTO staff_roles (email, role, display_name, active, created_at, updated_at)
             VALUES (?, ?, ?, ?, datetime('now'), datetime('now'))
             ON CONFLICT(email) DO UPDATE SET role=excluded.role, display_name=excluded.display_name, active=excluded.active, updated_at=datetime('now')\`
          )
            .bind(
              cleanEmail,
              targetRole,
              (body.displayName || cleanEmail).slice(0, 100),
              body.active === false ? 0 : 1
            )
            .run();
          await writeAuditLog(env.DB, user.email, 'UPSERT_STAFF', 'staff_roles', cleanEmail);
          return jsonResponse({ ok: true });
        }

        if (request.method === 'POST' && pathname === '/api/cf/admin/media') {
          if (!env.MEDIA_BUCKET) {
            return jsonResponse({ error: 'R2 MEDIA_BUCKET chưa được cấu hình.' }, 500);
          }
          const contentType = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
          if (!ALLOWED_IMAGE_MIME.has(contentType)) {
            return jsonResponse({ error: 'Chỉ cho phép tải lên ảnh WebP, PNG hoặc JPEG.' }, 400);
          }
          const buf = await request.arrayBuffer();
          if (buf.byteLength === 0 || buf.byteLength > 1_000_000) {
            return jsonResponse({ error: 'Dung lượng ảnh phải lớn hơn 0 và nhỏ hơn 1MB.' }, 400);
          }
          const ext = contentType === 'image/png' ? 'png' : contentType === 'image/jpeg' ? 'jpg' : 'webp';
          const objectName = \`\${Date.now()}-\${Math.random().toString(36).slice(2, 8)}.\${ext}\`;
          await env.MEDIA_BUCKET.put(\`media/\${objectName}\`, buf, {
            httpMetadata: { contentType },
          });
          return jsonResponse({ ok: true, key: objectName, url: \`/media/\${objectName}\`, bytes: buf.byteLength });
        }

        const dlMatch = pathname.match(/^\\/api\\/cf\\/admin\\/backups\\/([a-zA-Z0-9_-]+)\\/download$/);
        if (request.method === 'GET' && dlMatch) {
          if (!env.DB || !env.MEDIA_BUCKET) {
            return jsonResponse({ error: 'D1 hoặc R2 chưa được cấu hình.' }, 500);
          }
          const snapRow = await env.DB.prepare('SELECT * FROM backup_snapshots WHERE id = ? LIMIT 1')
            .bind(dlMatch[1])
            .first<{ id: string; r2_key: string }>();
          if (!snapRow) return jsonResponse({ error: 'Không tìm thấy bản snapshot.' }, 404);
          const obj = await env.MEDIA_BUCKET.get(snapRow.r2_key);
          if (!obj) return jsonResponse({ error: 'Không tìm thấy tệp snapshot trên R2.' }, 404);
          const jsonText = await obj.text();
          const format = url.searchParams.get('format') || 'json';
          if (format === 'sql') {
            const parsed = JSON.parse(jsonText) as {
              tables?: Record<string, Record<string, unknown>[]>;
            };
            const lines: string[] = ['-- Cloudflare D1 SQL Backup Export'];
            for (const [table, allowedCols] of Object.entries(RESTORE_TABLE_ALLOWLIST)) {
              const rows = parsed.tables?.[table] || [];
              for (const r of rows) {
                const cols = allowedCols.filter((c) => Object.prototype.hasOwnProperty.call(r, c));
                const vals = cols.map((c) => sqlLiteral(r[c]));
                lines.push(\`INSERT OR REPLACE INTO \${table} (\${cols.join(', ')}) VALUES (\${vals.join(', ')});\`);
              }
            }
            return new Response(lines.join('\\n'), {
              status: 200,
              headers: {
                'Content-Type': 'application/sql; charset=utf-8',
                'Content-Disposition': \`attachment; filename="\${snapRow.id}.sql"\`,
              },
            });
          }
          return new Response(jsonText, {
            status: 200,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Content-Disposition': \`attachment; filename="\${snapRow.id}.json"\`,
            },
          });
        }

        if (request.method === 'POST' && pathname === '/api/cf/admin/backups/restore') {
          if (user.role !== 'superadmin') {
            return jsonResponse({ error: 'Chỉ riêng SuperAdmin mới có quyền khôi phục dữ liệu.' }, 403);
          }
          if (!env.DB) return jsonResponse({ error: 'D1 chưa được cấu hình.' }, 500);
          const body = (await request.json().catch(() => ({}))) as {
            tables?: Record<string, Record<string, unknown>[]>;
          };
          if (!body.tables || typeof body.tables !== 'object') {
            return jsonResponse({ error: 'Dữ liệu snapshot JSON không hợp lệ.' }, 400);
          }
          // Tự động sao lưu an toàn trước khi ghi đè
          const safetySnap = await createBackupSnapshot(env, \`pre-restore:\${user.email}\`);
          const statements: D1PreparedStatementLike[] = [];
          for (const [tableName, allowedCols] of Object.entries(RESTORE_TABLE_ALLOWLIST)) {
            const rows = body.tables[tableName];
            if (!Array.isArray(rows)) continue;
            statements.push(env.DB.prepare(\`DELETE FROM \${tableName}\`));
            for (const row of rows) {
              if (!row || typeof row !== 'object') continue;
              const cols = allowedCols.filter((c) => Object.prototype.hasOwnProperty.call(row, c));
              if (cols.length === 0) continue;
              const placeholders = cols.map(() => '?').join(', ');
              const values = cols.map((c) => (row[c] === undefined ? null : row[c]));
              statements.push(
                env.DB.prepare(\`INSERT OR REPLACE INTO \${tableName} (\${cols.join(', ')}) VALUES (\${placeholders})\`).bind(
                  ...values
                )
              );
            }
          }
          if (statements.length > 0) {
            await env.DB.batch(statements);
          }
          if (env.PUBLIC_CACHE) {
            await env.PUBLIC_CACHE.delete(BOOTSTRAP_CACHE_KEY).catch(() => {});
          }
          await writeAuditLog(env.DB, user.email, 'RESTORE_BACKUP', 'all', safetySnap.id);
          return jsonResponse({ ok: true, safetySnapshotId: safetySnap.id });
        }

        return jsonResponse({ error: 'Endpoint không tồn tại.' }, 404);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Lỗi xác thực.';
        return jsonResponse({ error: msg.replace(/^UNAUTHORIZED:\\s*/, '') }, 401);
      }
    }

    return env.ASSETS.fetch(request);
  },

  async scheduled(_event: unknown, env: CfEnv): Promise<void> {
    if (!env.DB) return;
    await createBackupSnapshot(env, 'cron-03h-vn');
  },
};
`,
    },
    {
      path: 'server.ts',
      language: 'typescript',
      content: `import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import {
  hasAdminPrivileges,
  parseSuperadminList,
  RESTORE_TABLE_ALLOWLIST,
  verifyFirebaseBearerToken,
  type StaffRole,
  type VerifiedEdgeUser,
} from './cloudflare/authEdge.ts';

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.cwd(), '.data');
const LOCAL_DB_FILE = path.join(DATA_DIR, 'cf-d1-local.json');
const LOCAL_MEDIA_DIR = path.join(DATA_DIR, 'cf-r2-local', 'media');
const LOCAL_BACKUP_DIR = path.join(DATA_DIR, 'cf-r2-local', 'backups', 'db');

interface LocalDbState {
  app_settings: Array<{ key: string; value: string; updated_at: string }>;
  catalog_items: Array<Record<string, unknown>>;
  staff_roles: Array<{ email: string; role: StaffRole; display_name: string; active: number; created_at: string; updated_at: string }>;
  service_requests: Array<Record<string, unknown>>;
  audit_logs: Array<Record<string, unknown>>;
  backup_snapshots: Array<{ id: string; r2_key: string; created_by: string; row_counts_json: string; size_bytes: number; created_at: string }>;
}

const DEFAULT_CATALOG: Array<Record<string, unknown>> = ${seedJsonLiteral};

function readProjectIdFromConfig(): string {
  if (process.env.FIREBASE_PROJECT_ID) return process.env.FIREBASE_PROJECT_ID.trim();
  if (process.env.VITE_FIREBASE_PROJECT_ID) return process.env.VITE_FIREBASE_PROJECT_ID.trim();
  try {
    const raw = fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf-8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    return (parsed.projectId || '').trim();
  } catch {
    return '';
  }
}

async function ensureLocalStore(): Promise<LocalDbState> {
  await fsp.mkdir(LOCAL_MEDIA_DIR, { recursive: true });
  await fsp.mkdir(LOCAL_BACKUP_DIR, { recursive: true });
  try {
    const raw = await fsp.readFile(LOCAL_DB_FILE, 'utf-8');
    return JSON.parse(raw) as LocalDbState;
  } catch {
    const now = new Date().toISOString();
    const initial: LocalDbState = {
      app_settings: [
        { key: 'site_title', value: ${JSON.stringify(opts.title)}, updated_at: now },
        { key: 'site_subtitle', value: ${JSON.stringify(opts.subtitle)}, updated_at: now },
        { key: 'primary_color', value: ${JSON.stringify(primaryColor)}, updated_at: now },
      ],
      catalog_items: DEFAULT_CATALOG.map((item) => ({ ...item, created_at: now, updated_at: now })),
      staff_roles: [
        {
          email: ${JSON.stringify(superadmin)},
          role: 'superadmin',
          display_name: 'SuperAdmin',
          active: 1,
          created_at: now,
          updated_at: now,
        },
      ],
      service_requests: [],
      audit_logs: [],
      backup_snapshots: [],
    };
    await fsp.writeFile(LOCAL_DB_FILE, JSON.stringify(initial, null, 2), 'utf-8');
    return initial;
  }
}

async function saveLocalStore(state: LocalDbState): Promise<void> {
  await fsp.mkdir(DATA_DIR, { recursive: true });
  await fsp.writeFile(LOCAL_DB_FILE, JSON.stringify(state, null, 2), 'utf-8');
}

async function authenticateDevRequest(req: express.Request, db: LocalDbState): Promise<VerifiedEdgeUser> {
  const projectId = readProjectIdFromConfig();
  const verified = await verifyFirebaseBearerToken(req.headers.authorization || null, projectId);
  const superadmins = parseSuperadminList(process.env.SUPERADMIN_EMAILS || ${JSON.stringify(superadmin)});
  let role: StaffRole = superadmins.has(verified.email) ? 'superadmin' : 'guest';
  if (role !== 'superadmin') {
    const match = db.staff_roles.find((s) => s.email === verified.email && s.active === 1);
    if (match) role = match.role;
  }
  return { ...verified, role };
}

function sqlLiteral(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : '0';
  return \`'\${String(val).replace(/'/g, "''")}'\`;
}

async function createLocalBackup(db: LocalDbState, createdBy: string) {
  const tables: Record<string, Record<string, unknown>[]> = {
    app_settings: db.app_settings,
    catalog_items: db.catalog_items,
    staff_roles: db.staff_roles,
    service_requests: db.service_requests,
    audit_logs: db.audit_logs,
  };
  const rowCounts = Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length]));
  const id = \`snap_\${Date.now()}_\${Math.random().toString(36).slice(2, 6)}\`;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fileName = \`\${stamp}_\${id}.json\`;
  const r2Key = \`backups/db/\${fileName}\`;
  const body = JSON.stringify({ schemaVersion: '1.0', snapshotId: id, createdAt: new Date().toISOString(), createdBy, rowCounts, tables }, null, 2);
  await fsp.writeFile(path.join(LOCAL_BACKUP_DIR, fileName), body, 'utf-8');
  const snapRecord = {
    id,
    r2_key: r2Key,
    created_by: createdBy,
    row_counts_json: JSON.stringify(rowCounts),
    size_bytes: Buffer.byteLength(body),
    created_at: new Date().toISOString(),
  };
  db.backup_snapshots.unshift(snapRecord);
  db.backup_snapshots = db.backup_snapshots.slice(0, 30);
  await saveLocalStore(db);
  return snapRecord;
}

const app = express();
app.use(express.json({ limit: '4mb' }));
app.use((_req, res, next) => {
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  next();
});

app.get('/api/cf/health', (_req, res) => {
  res.json({
    ok: true,
    runtime: 'node-dev-parity',
    d1Bound: true,
    r2Bound: true,
    kvBound: true,
    firebaseProjectConfigured: Boolean(readProjectIdFromConfig()),
  });
});

app.get('/api/cf/bootstrap', async (_req, res) => {
  const db = await ensureLocalStore();
  const settings = Object.fromEntries(db.app_settings.map((s) => [s.key, s.value]));
  const catalog = db.catalog_items.filter((c) => Number(c.is_public) === 1);
  res.json({ settings, catalog });
});

app.get('/media/*', async (req, res) => {
  const rawKey = decodeURIComponent((req.params as Record<string, string>)[0] || '');
  if (!rawKey || rawKey.includes('..') || rawKey.includes('\\\\') || rawKey.startsWith('backups/')) {
    res.status(403).json({ error: 'Đường dẫn bị cấm.' });
    return;
  }
  const safePath = path.resolve(LOCAL_MEDIA_DIR, rawKey.replace(/^media\\//, ''));
  if (!safePath.startsWith(LOCAL_MEDIA_DIR + path.sep)) {
    res.status(403).json({ error: 'Đường dẫn không hợp lệ.' });
    return;
  }
  if (!fs.existsSync(safePath)) {
    res.status(404).send('Not Found');
    return;
  }
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(safePath);
});

app.post('/api/cf/admin/backups', async (req, res) => {
  try {
    const db = await ensureLocalStore();
    const tokenHeader = req.headers['x-backup-token'];
    const envToken = process.env.CF_BACKUP_TOKEN;
    let actor = 'admin';
    if (envToken && tokenHeader === envToken) {
      actor = 'github-actions-cron';
    } else {
      const user = await authenticateDevRequest(req, db);
      if (!hasAdminPrivileges(user.role)) {
        res.status(403).json({ error: 'Chỉ Admin hoặc SuperAdmin mới được tạo snapshot.' });
        return;
      }
      actor = user.email;
    }
    const snapshot = await createLocalBackup(db, actor);
    res.json({ ok: true, snapshot });
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message.replace(/^UNAUTHORIZED:\\s*/, '') : 'Lỗi xác thực.' });
  }
});

app.get('/api/cf/me', async (req, res) => {
  try {
    const db = await ensureLocalStore();
    const user = await authenticateDevRequest(req, db);
    res.json({ user });
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message.replace(/^UNAUTHORIZED:\\s*/, '') : 'Chưa đăng nhập.' });
  }
});

app.get('/api/cf/requests', async (req, res) => {
  try {
    const db = await ensureLocalStore();
    const user = await authenticateDevRequest(req, db);
    const list = hasAdminPrivileges(user.role)
      ? db.service_requests
      : db.service_requests.filter((r) => r.user_uid === user.uid);
    res.json({ requests: list });
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message.replace(/^UNAUTHORIZED:\\s*/, '') : 'Chưa đăng nhập.' });
  }
});

app.post('/api/cf/requests', async (req, res) => {
  try {
    const db = await ensureLocalStore();
    const user = await authenticateDevRequest(req, db);
    const id = \`req_\${Date.now()}\`;
    db.service_requests.unshift({
      id,
      user_uid: user.uid,
      user_email: user.email,
      customer_name: String(req.body?.customerName || user.name || user.email).slice(0, 120),
      note: String(req.body?.note || '').slice(0, 500),
      status: 'pending',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
    await saveLocalStore(db);
    res.json({ ok: true, id });
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message.replace(/^UNAUTHORIZED:\\s*/, '') : 'Chưa đăng nhập.' });
  }
});

app.get('/api/cf/admin/status', async (req, res) => {
  try {
    const db = await ensureLocalStore();
    const user = await authenticateDevRequest(req, db);
    if (!hasAdminPrivileges(user.role)) {
      res.status(403).json({ error: 'Yêu cầu quyền Admin hoặc SuperAdmin.' });
      return;
    }
    const tableCounts = {
      app_settings: db.app_settings.length,
      catalog_items: db.catalog_items.length,
      staff_roles: db.staff_roles.length,
      service_requests: db.service_requests.length,
      audit_logs: db.audit_logs.length,
    };
    res.json({
      runtime: 'node-dev-parity',
      bindings: { d1: true, r2: true, kv: true, gmailAuth: true },
      tableCounts,
      snapshots: db.backup_snapshots,
    });
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message.replace(/^UNAUTHORIZED:\\s*/, '') : 'Lỗi xác thực.' });
  }
});

app.post('/api/cf/admin/catalog', async (req, res) => {
  try {
    const db = await ensureLocalStore();
    const user = await authenticateDevRequest(req, db);
    if (!hasAdminPrivileges(user.role)) {
      res.status(403).json({ error: 'Yêu cầu quyền Admin.' });
      return;
    }
    const title = String(req.body?.title || '').trim();
    if (!title) {
      res.status(400).json({ error: 'Tiêu đề không được để trống.' });
      return;
    }
    const id = String(req.body?.id || \`item_\${Date.now()}\`).replace(/[^a-zA-Z0-9_-]/g, '');
    const idx = db.catalog_items.findIndex((i) => i.id === id);
    const record = {
      id,
      title: title.slice(0, 140),
      subtitle: '',
      category: String(req.body?.category || 'Chung').slice(0, 60),
      description: String(req.body?.description || '').slice(0, 500),
      image_key: String(req.body?.imageKey || '').slice(0, 160),
      price_or_meta: String(req.body?.priceOrMeta || '').slice(0, 60),
      is_public: 1,
      sort_order: 10,
      updated_at: new Date().toISOString(),
    };
    if (idx >= 0) db.catalog_items[idx] = { ...db.catalog_items[idx], ...record };
    else db.catalog_items.push({ ...record, created_at: new Date().toISOString() });
    await saveLocalStore(db);
    res.json({ ok: true, id });
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message.replace(/^UNAUTHORIZED:\\s*/, '') : 'Lỗi xác thực.' });
  }
});

app.get('/api/cf/admin/staff', async (req, res) => {
  try {
    const db = await ensureLocalStore();
    const user = await authenticateDevRequest(req, db);
    if (!hasAdminPrivileges(user.role)) {
      res.status(403).json({ error: 'Yêu cầu quyền Admin.' });
      return;
    }
    res.json({ staff: db.staff_roles });
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message.replace(/^UNAUTHORIZED:\\s*/, '') : 'Lỗi xác thực.' });
  }
});

app.post('/api/cf/admin/staff', async (req, res) => {
  try {
    const db = await ensureLocalStore();
    const user = await authenticateDevRequest(req, db);
    if (!hasAdminPrivileges(user.role)) {
      res.status(403).json({ error: 'Yêu cầu quyền Admin.' });
      return;
    }
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!email.includes('@')) {
      res.status(400).json({ error: 'Email không hợp lệ.' });
      return;
    }
    const role: StaffRole = ['superadmin', 'admin', 'staff', 'guest'].includes(req.body?.role)
      ? req.body.role
      : 'staff';
    if (role === 'superadmin' && user.role !== 'superadmin') {
      res.status(403).json({ error: 'Chỉ SuperAdmin mới được gán quyền SuperAdmin.' });
      return;
    }
    const now = new Date().toISOString();
    const existing = db.staff_roles.findIndex((s) => s.email === email);
    const entry = { email, role, display_name: String(req.body?.displayName || email), active: req.body?.active === false ? 0 : 1, created_at: now, updated_at: now };
    if (existing >= 0) db.staff_roles[existing] = { ...db.staff_roles[existing], ...entry };
    else db.staff_roles.push(entry);
    await saveLocalStore(db);
    res.json({ ok: true });
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message.replace(/^UNAUTHORIZED:\\s*/, '') : 'Lỗi xác thực.' });
  }
});

app.post('/api/cf/admin/media', express.raw({ type: ['image/webp', 'image/png', 'image/jpeg'], limit: '1mb' }), async (req, res) => {
  try {
    const db = await ensureLocalStore();
    const user = await authenticateDevRequest(req, db);
    if (!hasAdminPrivileges(user.role)) {
      res.status(403).json({ error: 'Yêu cầu quyền Admin.' });
      return;
    }
    const ct = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    const ext = ct === 'image/png' ? 'png' : ct === 'image/jpeg' ? 'jpg' : 'webp';
    const fileName = \`\${Date.now()}-\${Math.random().toString(36).slice(2, 8)}.\${ext}\`;
    const body = req.body as Buffer;
    await fsp.writeFile(path.join(LOCAL_MEDIA_DIR, fileName), body);
    res.json({ ok: true, key: fileName, url: \`/media/\${fileName}\`, bytes: body.byteLength });
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message.replace(/^UNAUTHORIZED:\\s*/, '') : 'Lỗi upload.' });
  }
});

app.get('/api/cf/admin/backups/:id/download', async (req, res) => {
  try {
    const db = await ensureLocalStore();
    const user = await authenticateDevRequest(req, db);
    if (!hasAdminPrivileges(user.role)) {
      res.status(403).json({ error: 'Yêu cầu quyền Admin.' });
      return;
    }
    const snap = db.backup_snapshots.find((s) => s.id === req.params.id);
    if (!snap) {
      res.status(404).json({ error: 'Không tìm thấy bản snapshot.' });
      return;
    }
    const fileName = path.basename(snap.r2_key);
    const jsonText = await fsp.readFile(path.join(LOCAL_BACKUP_DIR, fileName), 'utf-8');
    if (req.query.format === 'sql') {
      const parsed = JSON.parse(jsonText) as { tables?: Record<string, Record<string, unknown>[]> };
      const lines = ['-- Dev Parity D1 SQL Backup Export'];
      for (const [table, cols] of Object.entries(RESTORE_TABLE_ALLOWLIST)) {
        for (const row of parsed.tables?.[table] || []) {
          const validCols = cols.filter((c) => Object.prototype.hasOwnProperty.call(row, c));
          lines.push(\`INSERT OR REPLACE INTO \${table} (\${validCols.join(', ')}) VALUES (\${validCols.map((c) => sqlLiteral(row[c])).join(', ')});\`);
        }
      }
      res.setHeader('Content-Type', 'application/sql; charset=utf-8');
      res.setHeader('Content-Disposition', \`attachment; filename="\${snap.id}.sql"\`);
      res.send(lines.join('\\n'));
      return;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', \`attachment; filename="\${snap.id}.json"\`);
    res.send(jsonText);
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message.replace(/^UNAUTHORIZED:\\s*/, '') : 'Lỗi tải snapshot.' });
  }
});

app.post('/api/cf/admin/backups/restore', async (req, res) => {
  try {
    const db = await ensureLocalStore();
    const user = await authenticateDevRequest(req, db);
    if (user.role !== 'superadmin') {
      res.status(403).json({ error: 'Chỉ SuperAdmin mới được phép khôi phục dữ liệu.' });
      return;
    }
    const safety = await createLocalBackup(db, \`pre-restore:\${user.email}\`);
    const incoming = req.body?.tables as Record<string, Record<string, unknown>[]> | undefined;
    if (!incoming || typeof incoming !== 'object') {
      res.status(400).json({ error: 'Tệp snapshot JSON không hợp lệ.' });
      return;
    }
    if (Array.isArray(incoming.app_settings)) db.app_settings = incoming.app_settings as LocalDbState['app_settings'];
    if (Array.isArray(incoming.catalog_items)) db.catalog_items = incoming.catalog_items;
    if (Array.isArray(incoming.staff_roles)) db.staff_roles = incoming.staff_roles as LocalDbState['staff_roles'];
    if (Array.isArray(incoming.service_requests)) db.service_requests = incoming.service_requests;
    if (Array.isArray(incoming.audit_logs)) db.audit_logs = incoming.audit_logs;
    await saveLocalStore(db);
    res.json({ ok: true, safetySnapshotId: safety.id });
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message.replace(/^UNAUTHORIZED:\\s*/, '') : 'Lỗi khôi phục.' });
  }
});

async function startServer() {
  await ensureLocalStore();
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => res.sendFile(path.join(distDir, 'index.html')));
  }
  app.listen(PORT, '0.0.0.0', () => {
    console.log(\`Server running at http://0.0.0.0:\${PORT}\`);
  });
}

startServer().catch((err) => {
  console.error('Server boot error:', err);
  process.exit(1);
});
`,
    },
    {
      path: '.github/workflows/deploy-cloudflare.yml',
      language: 'yaml',
      content: `name: Deploy to Cloudflare Workers

on:
  push:
    branches:
      - main

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: '22'
          cache: 'npm'

      - name: Install dependencies
        run: npm ci

      - name: Typecheck & Build
        run: npm run lint && npm run build

      - name: Apply D1 Migrations
        uses: cloudflare/wrangler-action@v3
        with:
          apiToken: \${{ secrets.CLOUDFLARE_API_TOKEN }}
          accountId: \${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
          command: d1 migrations apply ${slug}-db --remote

      - name: Deploy Worker & Static Assets
        uses: cloudflare/wrangler-action@v3
        with:
          apiToken: \${{ secrets.CLOUDFLARE_API_TOKEN }}
          accountId: \${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
          command: deploy
`,
    },
    {
      path: '.github/workflows/backup-database-daily.yml',
      language: 'yaml',
      content: `name: Daily D1 Database Backup

on:
  schedule:
    - cron: '15 20 * * *'
  workflow_dispatch:

jobs:
  backup:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: '22'

      - name: Export Cloudflare D1 SQL
        uses: cloudflare/wrangler-action@v3
        with:
          apiToken: \${{ secrets.CLOUDFLARE_API_TOKEN }}
          accountId: \${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
          command: d1 export ${slug}-db --remote --output=d1-backup.sql

      - name: Upload SQL Artifact (30 days)
        uses: actions/upload-artifact@v4
        with:
          name: d1-backup-\${{ github.run_id }}
          path: d1-backup.sql
          retention-days: 30

      - name: Trigger R2 Snapshot API
        if: secrets.PRODUCTION_APP_URL != '' && secrets.CF_BACKUP_TOKEN != ''
        run: |
          curl -fsSL -X POST "\${{ secrets.PRODUCTION_APP_URL }}/api/cf/admin/backups" \\
            -H "X-Backup-Token: \${{ secrets.CF_BACKUP_TOKEN }}"
`,
    },
    {
      path: 'src/lib/webpCompressor.ts',
      language: 'typescript',
      content: `export async function compressImageToWebP(
  file: File,
  maxBytes = 295_000,
  maxDimension = 1600
): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Trình duyệt không hỗ trợ xử lý ảnh Canvas.');
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  let quality = 0.86;
  let blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/webp', quality)
  );

  while (blob && blob.size > maxBytes && quality > 0.35) {
    quality -= 0.12;
    blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/webp', quality)
    );
  }

  if (!blob) {
    throw new Error('Không thể nén ảnh sang định dạng WebP.');
  }
  return blob;
}
`,
    },
    {
      path: 'src/lib/firebaseAuth.ts',
      language: 'typescript',
      content: `import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';

const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env || {};

const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY || '',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: env.VITE_FIREBASE_PROJECT_ID || ${JSON.stringify(firebaseProj)},
  appId: env.VITE_FIREBASE_APP_ID || '',
};

export const isFirebaseConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);

const app = isFirebaseConfigured
  ? getApps()[0] || initializeApp(firebaseConfig)
  : null;

export const auth = app ? getAuth(app) : null;
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });

export async function signInWithGmailPopup(): Promise<User> {
  if (!auth) {
    throw new Error(
      'Chưa cấu hình biến VITE_FIREBASE_API_KEY và VITE_FIREBASE_PROJECT_ID trong Secrets / .env.'
    );
  }
  const result = await signInWithPopup(auth, provider);
  return result.user;
}

export async function signOutGmailUser(): Promise<void> {
  if (auth) await signOut(auth);
}
`,
    },
    {
      path: 'src/components/ErrorBoundary.tsx',
      language: 'tsx',
      content: `import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Đã xảy ra lỗi giao diện.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-base font-semibold">Đã gặp sự cố hiển thị</h2>
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
            >
              Khôi phục giao diện ngay
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
`,
    },
    {
      path: 'src/components/CloudflareBackupAdminTab.tsx',
      language: 'tsx',
      content: `import React, { useCallback, useEffect, useState } from 'react';
import { compressImageToWebP } from '../lib/webpCompressor';

interface SnapshotRow {
  id: string;
  r2_key: string;
  created_by: string;
  row_counts_json: string;
  size_bytes: number;
  created_at: string;
}

interface StatusResponse {
  runtime: string;
  bindings: { d1: boolean; r2: boolean; kv: boolean; gmailAuth: boolean };
  tableCounts: Record<string, number>;
  snapshots: SnapshotRow[];
}

export const CloudflareBackupAdminTab: React.FC<{
  getIdToken: () => Promise<string>;
  userRole: string;
}> = ({ getIdToken, userRole }) => {
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploadedMediaUrl, setUploadedMediaUrl] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const token = await getIdToken();
      const res = await fetch('/api/cf/admin/status', {
        headers: { Authorization: \`Bearer \${token}\` },
      });
      if (!res.ok) throw new Error('Không tải được trạng thái Cloudflare.');
      setStatus((await res.json()) as StatusResponse);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Lỗi kết nối.');
    }
  }, [getIdToken]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleCreateSnapshot = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const token = await getIdToken();
      const res = await fetch('/api/cf/admin/backups', {
        method: 'POST',
        headers: { Authorization: \`Bearer \${token}\` },
      });
      if (!res.ok) throw new Error('Không thể tạo snapshot.');
      setNotice('Đã tạo bản sao lưu D1 → R2 thành công.');
      await loadStatus();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Lỗi tạo snapshot.');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadSnapshot = async (id: string, format: 'json' | 'sql') => {
    const token = await getIdToken();
    const res = await fetch(\`/api/cf/admin/backups/\${id}/download?format=\${format}\`, {
      headers: { Authorization: \`Bearer \${token}\` },
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = \`\${id}.\${format}\`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setNotice(null);
    try {
      const parsed = JSON.parse(await file.text()) as { tables?: unknown };
      const token = await getIdToken();
      const res = await fetch('/api/cf/admin/backups/restore', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: \`Bearer \${token}\`,
        },
        body: JSON.stringify({ tables: parsed.tables || parsed }),
      });
      const data = (await res.json()) as { error?: string; safetySnapshotId?: string };
      if (!res.ok) throw new Error(data.error || 'Khôi phục thất bại.');
      setNotice(\`Đã khôi phục dữ liệu. Bản sao lưu an toàn trước khi ghi đè: \${data.safetySnapshotId}\`);
      await loadStatus();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Lỗi khôi phục JSON.');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleWebpUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setNotice(null);
    try {
      const webpBlob = await compressImageToWebP(file, 295_000);
      const token = await getIdToken();
      const res = await fetch('/api/cf/admin/media', {
        method: 'POST',
        headers: {
          'Content-Type': 'image/webp',
          Authorization: \`Bearer \${token}\`,
        },
        body: webpBlob,
      });
      const data = (await res.json()) as { url?: string; bytes?: number; error?: string };
      if (!res.ok) throw new Error(data.error || 'Upload R2 thất bại.');
      setUploadedMediaUrl(data.url || null);
      setNotice(\`Đã nén WebP (\${Math.round((data.bytes || 0) / 1024)} KB) và lưu vào R2: \${data.url}\`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Lỗi nén/tải ảnh.');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Cổng Quản trị Cloudflare &amp; Backup</h2>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              D1: {status?.bindings.d1 ? 'Sẵn sàng' : 'Chưa gắn'} · R2:{' '}
              {status?.bindings.r2 ? 'Sẵn sàng' : 'Chưa gắn'} · KV:{' '}
              {status?.bindings.kv ? 'Sẵn sàng' : 'Chưa gắn'} · Quyền: {userRole}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleCreateSnapshot}
              className="rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              Tạo Snapshot ngay
            </button>
            {userRole === 'superadmin' && (
              <label className="cursor-pointer rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:hover:bg-slate-800">
                Khôi phục từ .json
                <input type="file" accept=".json" className="hidden" onChange={handleRestoreFile} />
              </label>
            )}
          </div>
        </div>

        {notice && (
          <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800">
            {notice}
          </p>
        )}

        <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="text-xs font-semibold">Tối ưu WebP (&lt;300KB) &amp; Upload R2</div>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <label className="cursor-pointer rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
              Chọn ảnh để nén WebP → R2
              <input type="file" accept="image/*" className="hidden" onChange={handleWebpUpload} />
            </label>
            {uploadedMediaUrl && (
              <span className="font-mono text-xs text-blue-600 dark:text-blue-400">
                {uploadedMediaUrl}
              </span>
            )}
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-sm font-semibold">Danh sách Snapshot Backup ({status?.snapshots.length || 0})</h3>
        <div className="mt-3 divide-y divide-slate-100 text-xs dark:divide-slate-800">
          {(status?.snapshots || []).map((s) => (
            <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <div>
                <div className="font-mono font-medium">{s.id}</div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  {s.created_by} · {Math.max(1, Math.round(s.size_bytes / 1024))} KB · {s.created_at}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleDownloadSnapshot(s.id, 'json')}
                  className="rounded border border-slate-200 px-2.5 py-1 text-[11px] font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  Tải .json
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadSnapshot(s.id, 'sql')}
                  className="rounded border border-slate-200 px-2.5 py-1 text-[11px] font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  Tải .sql
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
`,
    },
  ];
}

export function buildCloudflareBlueprintStarterFiles(
  opts: BlueprintScaffoldOptions
): CloneFile[] {
  const slug = sanitizeSlug(opts.slug);
  const superadmin = (opts.superadminEmail || 'toankhaisangadmin@gmail.com').trim().toLowerCase();
  const supportFiles = buildCloudflareBlueprintSupportFiles(opts);

  const appFiles: CloneFile[] = [
    {
      path: 'metadata.json',
      language: 'json',
      content: JSON.stringify(
        {
          name: opts.title.slice(0, 80),
          description: opts.subtitle.slice(0, 220),
          requestFramePermissions: [],
        },
        null,
        2
      ),
    },
    {
      path: 'package.json',
      language: 'json',
      content: JSON.stringify(
        {
          name: slug,
          private: true,
          version: '1.0.0',
          type: 'module',
          scripts: {
            dev: 'tsx server.ts',
            build: 'vite build',
            start: 'tsx server.ts',
            preview: 'vite preview',
            lint: 'tsc --noEmit',
          },
          dependencies: {
            dotenv: '^16.4.7',
            express: '^4.21.2',
            firebase: '^11.6.0',
            'lucide-react': '^0.546.0',
            react: '^19.0.1',
            'react-dom': '^19.0.1',
            tsx: '^4.19.2',
          },
          devDependencies: {
            '@tailwindcss/vite': '^4.1.4',
            '@types/express': '^4.17.21',
            '@types/node': '^22.14.0',
            '@types/react': '^19.0.10',
            '@types/react-dom': '^19.0.10',
            '@vitejs/plugin-react': '^4.5.2',
            tailwindcss: '^4.1.4',
            typescript: '^5.8.2',
            vite: '^6.3.5',
          },
        },
        null,
        2
      ),
    },
    {
      path: 'tsconfig.json',
      language: 'json',
      content: JSON.stringify(
        {
          compilerOptions: {
            target: 'ES2022',
            useDefineForClassFields: true,
            lib: ['ES2022', 'DOM', 'DOM.Iterable'],
            module: 'ESNext',
            skipLibCheck: true,
            moduleResolution: 'bundler',
            allowImportingTsExtensions: true,
            resolveJsonModule: true,
            isolatedModules: true,
            noEmit: true,
            jsx: 'react-jsx',
          },
          include: ['src', 'cloudflare', 'server.ts'],
          exclude: ['dist'],
        },
        null,
        2
      ),
    },
    {
      path: 'vite.config.ts',
      language: 'typescript',
      content: `import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
});
`,
    },
    {
      path: 'index.html',
      language: 'html',
      content: `<!doctype html>
<html lang="vi">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtmlAttr(opts.title)}</title>
    <meta name="description" content="${escapeHtmlAttr(opts.subtitle)}" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`,
    },
    {
      path: 'src/vite-env.d.ts',
      language: 'typescript',
      content: `/// <reference types="vite/client" />\n`,
    },
    {
      path: 'src/index.css',
      language: 'css',
      content: `@import "tailwindcss";
@custom-variant dark (&:where(.dark, .dark *));
`,
    },
    {
      path: 'src/main.tsx',
      language: 'tsx',
      content: `import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
`,
    },
    {
      path: 'src/App.tsx',
      language: 'tsx',
      content: `import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { CloudflareBackupAdminTab } from './components/CloudflareBackupAdminTab';
import {
  auth,
  isFirebaseConfigured,
  signInWithGmailPopup,
  signOutGmailUser,
} from './lib/firebaseAuth';

interface CatalogItem {
  id: string;
  title: string;
  category: string;
  description: string;
  price_or_meta: string;
}

const FALLBACK_CATALOG: CatalogItem[] = [
  {
    id: 'fallback-1',
    title: 'Cloudflare Workers + D1 Edge',
    category: 'Hạ tầng',
    description: 'API chuẩn tại Edge, dữ liệu D1 đồng bộ bản Dev Local (.data/cf-d1-local.json).',
    price_or_meta: 'Sẵn sàng',
  },
];

export default function App() {
  const [tab, setTab] = useState<'public' | 'admin'>('public');
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<string>('guest');
  const [catalog, setCatalog] = useState<CatalogItem[]>(FALLBACK_CATALOG);
  const [siteTitle, setSiteTitle] = useState(${JSON.stringify(opts.title)});
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/cf/bootstrap')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { settings?: { site_title?: string }; catalog?: CatalogItem[] } | null) => {
        if (data?.settings?.site_title) setSiteTitle(data.settings.site_title);
        if (data?.catalog?.length) setCatalog(data.catalog);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!auth) return;
    return onAuthStateChanged(auth, async (u) => {
      setUser(u);
      if (!u) {
        setRole('guest');
        return;
      }
      try {
        const token = await u.getIdToken();
        const res = await fetch('/api/cf/me', {
          headers: { Authorization: \`Bearer \${token}\` },
        });
        if (res.ok) {
          const data = (await res.json()) as { user?: { role?: string } };
          setRole(data.user?.role || 'guest');
        }
      } catch {
        setRole('guest');
      }
    });
  }, []);

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithGmailPopup();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Không thể đăng nhập Gmail.');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-8 px-6">
          <span className="text-base font-bold tracking-tight whitespace-nowrap shrink-0">
            {siteTitle}
          </span>
          <nav className="flex items-center gap-6 text-xs font-medium">
            <button
              type="button"
              onClick={() => setTab('public')}
              className="hover:text-blue-600 whitespace-nowrap shrink-0"
            >
              Trang công khai
            </button>
            <button
              type="button"
              onClick={() => setTab('admin')}
              className="hover:text-blue-600 whitespace-nowrap shrink-0"
            >
              Cloudflare &amp; Backup
            </button>
          </nav>
          <div className="shrink-0">
            {user ? (
              <button
                type="button"
                onClick={() => void signOutGmailUser()}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                Đăng xuất ({user.email})
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSignIn}
                className="rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
              >
                Đăng nhập Gmail
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8">
        {authError && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
            {authError}
          </div>
        )}

        {tab === 'public' ? (
          <section className="space-y-6">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">{siteTitle}</h1>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                ${escapeHtmlAttr(opts.subtitle)}
              </p>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              {catalog.map((item) => (
                <article
                  key={item.id}
                  className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold">{item.title}</h2>
                    <span className="font-mono text-[11px] text-slate-500">
                      {item.price_or_meta}
                    </span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {item.description}
                  </p>
                </article>
              ))}
            </div>
          </section>
        ) : user ? (
          role === 'superadmin' || role === 'admin' ? (
            <CloudflareBackupAdminTab
              getIdToken={() => user.getIdToken()}
              userRole={role}
            />
          ) : (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-xs text-amber-800">
              Tài khoản {user.email} chưa có quyền Admin/SuperAdmin (${escapeHtmlAttr(superadmin)}).
            </div>
          )
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-xs dark:border-slate-800 dark:bg-slate-900">
            {isFirebaseConfigured
              ? 'Vui lòng đăng nhập Gmail bằng nút góc trên bên phải để mở cổng quản trị Cloudflare & Backup.'
              : 'Hãy cấu hình VITE_FIREBASE_API_KEY và VITE_FIREBASE_PROJECT_ID trong Secrets / .env để bật đăng nhập Gmail.'}
          </div>
        )}
      </main>
    </div>
  );
}
`,
    },
  ];

  return [...supportFiles, ...appFiles];
}

export function buildBlueprintPreviewHtml(opts: BlueprintScaffoldOptions): string {
  const safeTitle = escapeHtmlAttr(opts.title);
  const safeSubtitle = escapeHtmlAttr(opts.subtitle);
  const safeEmail = escapeHtmlAttr(opts.superadminEmail || 'toankhaisangadmin@gmail.com');
  const slug = sanitizeSlug(opts.slug);

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-slate-50 text-slate-900 antialiased">
  <header class="border-b border-slate-200 bg-white">
    <div class="mx-auto flex h-14 max-w-5xl items-center justify-between gap-6 px-6">
      <span class="text-sm font-bold tracking-tight">${safeTitle}</span>
      <div class="flex items-center gap-4 text-xs font-medium">
        <button onclick="switchTab('public')" id="btn-public" class="text-blue-600">Trang công khai (/api/cf/bootstrap)</button>
        <button onclick="switchTab('admin')" id="btn-admin" class="text-slate-600 hover:text-slate-900">Cloudflare &amp; Backup</button>
      </div>
      <span class="font-mono text-[11px] text-slate-500">${safeEmail}</span>
    </div>
  </header>

  <main class="mx-auto max-w-5xl px-6 py-8">
    <div id="tab-public" class="space-y-6">
      <div>
        <h1 class="text-2xl font-bold tracking-tight">${safeTitle}</h1>
        <p class="mt-1.5 text-sm text-slate-600">${safeSubtitle}</p>
      </div>
      <div class="grid gap-4 md:grid-cols-2">
        <div class="rounded-xl border border-slate-200 bg-white p-5">
          <div class="flex items-center justify-between"><strong class="text-sm">Cloudflare D1 Edge SQL</strong><span class="font-mono text-[11px] text-slate-500">0001_initial_schema.sql</span></div>
          <p class="mt-2 text-xs text-slate-600">100% câu lệnh tham số hóa .prepare().bind() kèm Dev Parity .data/cf-d1-local.json.</p>
        </div>
        <div class="rounded-xl border border-slate-200 bg-white p-5">
          <div class="flex items-center justify-between"><strong class="text-sm">Cloudflare R2 + WebP</strong><span class="font-mono text-[11px] text-slate-500">/media/* · ETag 304</span></div>
          <p class="mt-2 text-xs text-slate-600">Nén ảnh WebP &lt;300KB tại trình duyệt, chặn path traversal và khóa công khai thư mục backups/.</p>
        </div>
        <div class="rounded-xl border border-slate-200 bg-white p-5">
          <div class="flex items-center justify-between"><strong class="text-sm">Gmail Auth + RS256 JWKS</strong><span class="font-mono text-[11px] text-slate-500">cloudflare/authEdge.ts</span></div>
          <p class="mt-2 text-xs text-slate-600">Xác thực Bearer Firebase ID Token đối chiếu trực tiếp Google JWKS và phân tầng RBAC.</p>
        </div>
        <div class="rounded-xl border border-slate-200 bg-white p-5">
          <div class="flex items-center justify-between"><strong class="text-sm">Cron &amp; GitHub Actions Backup</strong><span class="font-mono text-[11px] text-slate-500">03:00 VN · 30 ngày</span></div>
          <p class="mt-2 text-xs text-slate-600">Tự động export D1 → R2 JSON (giữ 30 bản) và GitHub Artifact .sql hằng đêm.</p>
        </div>
      </div>
    </div>

    <div id="tab-admin" class="hidden space-y-5">
      <div class="rounded-xl border border-slate-200 bg-white p-6">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="text-base font-semibold">Cổng Quản trị Cloudflare &amp; Backup (${slug})</h2>
            <p class="mt-1 text-xs text-slate-500">D1: Sẵn sàng · R2: Sẵn sàng · KV: Sẵn sàng · Gmail Auth: RS256</p>
          </div>
          <button onclick="addMockSnapshot()" class="rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700">Tạo Snapshot ngay</button>
        </div>
        <div id="snap-list" class="mt-4 divide-y divide-slate-100 text-xs">
          <div class="flex items-center justify-between py-2.5">
            <span class="font-mono">snap_initial_seed</span>
            <span class="text-slate-500">cron-03h-vn · 14 KB · .json / .sql</span>
          </div>
        </div>
      </div>
    </div>
  </main>

  <script>
    function switchTab(name) {
      document.getElementById('tab-public').classList.toggle('hidden', name !== 'public');
      document.getElementById('tab-admin').classList.toggle('hidden', name !== 'admin');
      document.getElementById('btn-public').className = name === 'public' ? 'text-blue-600 font-semibold' : 'text-slate-600';
      document.getElementById('btn-admin').className = name === 'admin' ? 'text-blue-600 font-semibold' : 'text-slate-600';
    }
    function addMockSnapshot() {
      var list = document.getElementById('snap-list');
      var row = document.createElement('div');
      row.className = 'flex items-center justify-between py-2.5';
      row.innerHTML = '<span class="font-mono">snap_' + Date.now() + '</span><span class="text-emerald-600">Vừa tạo · 15 KB · .json / .sql</span>';
      list.prepend(row);
    }
  </script>
</body>
</html>`;
}

export function buildCloudflareBlueprintProject(params?: {
  slug?: string;
  title?: string;
  subtitle?: string;
  superadminEmail?: string;
  firebaseProjectId?: string;
}): CloneProject {
  const now = new Date().toISOString();
  const slug = sanitizeSlug(params?.slug || 'cloudflare-aistudio-starter');
  const title = (params?.title || 'Cloudflare Full-Stack + Gmail Auth Starter').trim();
  const subtitle = (
    params?.subtitle ||
    'Bộ khung web chuẩn AI Studio triển khai Cloudflare Workers (D1 · R2 · KV), Gmail Auth RS256, WebP R2 và Backup tự động.'
  ).trim();
  const superadminEmail = (params?.superadminEmail || 'toankhaisangadmin@gmail.com').trim();
  const opts: BlueprintScaffoldOptions = {
    slug,
    title,
    subtitle,
    superadminEmail,
    firebaseProjectId: params?.firebaseProjectId || '',
    primaryColor: '#2563EB',
  };

  const files = buildCloudflareBlueprintStarterFiles(opts);

  return {
    id: `cf_blueprint_${Date.now()}`,
    createdAt: now,
    updatedAt: now,
    inputTarget: 'https://developers.cloudflare.com/workers/',
    outputStack: 'react-tailwind',
    integrationModuleSlug: slug,
    defaultPackageLayout: 'aistudio-root',
    sourceMeta: {
      detectedKind: 'web',
      title,
      subtitle,
      sourceUrl: 'https://developers.cloudflare.com/workers/',
      developerOrDomain: 'AI Studio + Cloudflare Workers Blueprint',
      categoryOrType: 'Full-Stack Starter Kit',
      extractedColors: ['#2563EB', '#0F172A', '#F8FAFC', '#16A34A'],
      extractionMethod: 'live-scrape',
    },
    blueprint: {
      architectureSummary:
        'Kiến trúc Cloudflare-Native kết hợp Dev Parity trên cổng 3000: Cloudflare Workers Static Assets + D1 SQLite (.prepare().bind()) + R2 Media WebP (/media/* ETag 304) + KV Cache (/api/cf/bootstrap) + Firebase Gmail Auth RS256 JWKS + Cron & GitHub Actions Backup.',
      designTokens: {
        colors: [
          { name: 'Primary Action', hex: '#2563EB', usage: 'CTA và trạng thái đang chọn' },
          { name: 'Deep Slate', hex: '#0F172A', usage: 'Văn bản chính & nền tối' },
          { name: 'Neutral Canvas', hex: '#F8FAFC', usage: 'Nền không gian làm việc' },
          { name: 'Nominal Green', hex: '#16A34A', usage: 'Trạng thái D1/R2/KV sẵn sàng' },
        ],
        fonts: ['Plus Jakarta Sans', 'JetBrains Mono'],
        layoutPattern: 'Top header 3 vùng + Trang công khai + Cổng Quản trị Cloudflare & Backup',
      },
      modules: [
        {
          name: 'cloudflare/worker.ts',
          role: 'Edge API & Cron',
          details: 'Phục vụ /api/cf/*, /media/* qua R2, cache KV /api/cf/bootstrap và Cron backup 03:00 VN.',
        },
        {
          name: 'cloudflare/authEdge.ts',
          role: 'Gmail Auth RS256',
          details: 'Xác thực Firebase ID Token bằng Web Crypto đối chiếu Google JWKS và phân quyền RBAC D1.',
        },
        {
          name: 'server.ts',
          role: 'AI Studio Dev Parity',
          details: 'Express cổng 3000 + vite.middlewares giả lập D1/R2 bền vững trong .data/cf-d1-local.json.',
        },
        {
          name: 'CloudflareBackupAdminTab.tsx',
          role: 'Admin & Restore',
          details: 'Tạo snapshot 1 chạm, tải .json/.sql, nén ảnh WebP → R2 và khôi phục dữ liệu (SuperAdmin).',
        },
      ],
      featuresImplemented: [
        'Đầy đủ README.md, CLOUDFLARE_DEPLOY.md và AI_STUDIO_BLUEPRINT.md để cài đặt ngay',
        'Cloudflare D1 migration 0001_initial_schema.sql + seed.sql và 100% truy vấn tham số hóa',
        'Xác thực Gmail (Firebase Popup + Web Crypto RS256 JWKS) với RBAC 4 cấp',
        'Tối ưu ảnh WebP (< 300KB) upload lên R2 và phục vụ /media/* có ETag 304',
        'GitHub Actions CI/CD (deploy-cloudflare.yml) và Backup hằng đêm (backup-database-daily.yml)',
      ],
      setupSteps: [
        'Tải gói .zip về máy và giải nén (toàn bộ mã nguồn & README.md nằm sẵn ở thư mục gốc).',
        'Nạp thư mục vừa giải nén vào Google AI Studio mới rồi chạy npm install && npm run dev (cổng 3000).',
        'Để deploy lên Cloudflare: làm theo từng lệnh Wrangler trong CLOUDFLARE_DEPLOY.md.',
      ],
    },
    extractedData: {
      rawTitle: title,
      rawDescription: subtitle,
      language: 'vi',
      navItems: [
        { label: 'Trang công khai', href: '#public' },
        { label: 'Cloudflare & Backup', href: '#admin' },
      ],
      headings: [title, 'Cổng Quản trị Cloudflare & Backup'],
      ctas: ['Đăng nhập Gmail', 'Tạo Snapshot ngay', 'Tải .sql', 'Tải .json'],
      sections: [
        {
          heading: 'Hạ tầng Cloudflare Production + AI Studio Dev Parity',
          summary:
            'Đồng bộ 100% hợp đồng API /api/cf/* giữa Cloudflare Workers (D1, R2, KV) và Express + .data/cf-d1-local.json.',
        },
        {
          heading: 'Tự động hóa Backup & CI/CD',
          summary:
            'Cron Trigger 03:00 sáng VN backup D1 → R2 (30 bản) kèm GitHub Actions deploy & export .sql hằng đêm.',
        },
      ],
      structuredItems: [
        {
          title: 'cloudflare/worker.ts + authEdge.ts',
          description: 'Edge API, R2 /media/* proxy, KV public cache và xác thực RS256 Google JWKS.',
          meta: 'Workers Edge',
        },
        {
          title: 'cloudflare/d1/migrations/0001_initial_schema.sql',
          description: 'Bộ bảng D1 chuẩn: app_settings, catalog_items, staff_roles, service_requests, audit_logs, backup_snapshots.',
          meta: 'D1 SQLite',
        },
        {
          title: 'README.md + CLOUDFLARE_DEPLOY.md',
          description: 'Tài liệu cài đặt chi tiết cho Google AI Studio, Local Dev, Wrangler và GitHub Actions.',
          meta: 'Tài liệu .md',
        },
      ],
      mediaUrls: [],
      jsonLdSummary: [],
      fonts: ['Plus Jakarta Sans', 'JetBrains Mono'],
      rawTextPreview: subtitle,
    },
    files,
    previewHtml: buildBlueprintPreviewHtml(opts),
  };
}
