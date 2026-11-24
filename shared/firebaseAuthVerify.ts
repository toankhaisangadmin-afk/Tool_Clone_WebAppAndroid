export const SUPERADMIN_EMAIL = 'toankhaisangadmin@gmail.com';

const GOOGLE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

interface CachedJwks {
  keys: JsonWebKey[];
  expiresAt: number;
}

let jwksCache: CachedJwks | null = null;

function decodeBase64UrlToUint8Array(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') +
    '==='.slice((input.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const bytes = decodeBase64UrlToUint8Array(segment);
  const text = new TextDecoder('utf-8').decode(bytes);
  return JSON.parse(text) as T;
}

async function getGoogleJwks(): Promise<JsonWebKey[]> {
  const now = Date.now();
  if (jwksCache && jwksCache.expiresAt > now) {
    return jwksCache.keys;
  }

  const res = await fetch(GOOGLE_JWKS_URL, {
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error('Không thể tải khóa xác thực Google Firebase.');
  }

  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const ttlMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600_000;

  const data = (await res.json()) as { keys?: JsonWebKey[] };
  const keys = data.keys || [];
  jwksCache = {
    keys,
    expiresAt: now + Math.min(ttlMs, 3600_000),
  };
  return keys;
}

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
}

export async function verifyFirebaseIdToken(
  idToken: string,
  projectId: string
): Promise<VerifiedFirebaseUser> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Token xác thực không hợp lệ.');
  }

  const [headerSeg, payloadSeg, sigSeg] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerSeg);
  const payload = decodeBase64UrlJson<{
    aud?: string;
    iss?: string;
    sub?: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
    exp?: number;
    iat?: number;
  }>(payloadSeg);

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Thuật toán token không được hỗ trợ.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId) {
    throw new Error('Token không thuộc dự án Firebase này.');
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Nguồn phát hành token không hợp lệ.');
  }
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new Error('Token thiếu thông tin người dùng.');
  }
  if (typeof payload.exp !== 'number' || payload.exp < nowSec - 30) {
    throw new Error('Phiên đăng nhập Gmail đã hết hạn. Vui lòng đăng nhập lại.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Thời gian phát hành token không hợp lệ.');
  }

  const keys = await getGoogleJwks();
  const matchingKey = keys.find((k) => (k as { kid?: string }).kid === header.kid);
  if (!matchingKey) {
    // Force refresh once in case Google rotated keys
    jwksCache = null;
    const refreshed = await getGoogleJwks();
    const retryKey = refreshed.find((k) => (k as { kid?: string }).kid === header.kid);
    if (!retryKey) {
      throw new Error('Không tìm thấy khóa công khai phù hợp để xác minh token.');
    }
    return verifySignatureAndBuildUser(headerSeg, payloadSeg, sigSeg, retryKey, payload);
  }

  return verifySignatureAndBuildUser(headerSeg, payloadSeg, sigSeg, matchingKey, payload);
}

async function verifySignatureAndBuildUser(
  headerSeg: string,
  payloadSeg: string,
  sigSeg: string,
  jwk: JsonWebKey,
  payload: { sub?: string; email?: string; email_verified?: boolean; name?: string }
): Promise<VerifiedFirebaseUser> {
  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );

  const signedBytes = new TextEncoder().encode(`${headerSeg}.${payloadSeg}`);
  const sigBytes = decodeBase64UrlToUint8Array(sigSeg);

  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    sigBytes as BufferSource,
    signedBytes as BufferSource
  );

  if (!valid) {
    throw new Error('Chữ ký xác thực phiên đăng nhập không hợp lệ.');
  }

  const email = (payload.email || '').trim().toLowerCase();
  if (!email) {
    throw new Error('Tài khoản đăng nhập thiếu địa chỉ Gmail.');
  }

  return {
    uid: payload.sub!,
    email,
    emailVerified: payload.email_verified === true,
    name: payload.name,
  };
}

export function encodeEmailDocId(email: string): string {
  return email
    .trim()
    .toLowerCase()
    .replace(/@/g, '_at_')
    .replace(/\./g, '_dot_')
    .replace(/[^a-z0-9_-]/g, '_')
    .slice(0, 128);
}

export interface DownloadPermissionResult {
  allowed: boolean;
  role: 'superadmin' | 'approved_user' | 'denied';
  reason?: string;
}

export async function checkUserDownloadPermission(params: {
  idToken: string;
  user: VerifiedFirebaseUser;
  projectId: string;
  firestoreDatabaseId: string;
}): Promise<DownloadPermissionResult> {
  const { idToken, user, projectId, firestoreDatabaseId } = params;

  if (!user.emailVerified) {
    return {
      allowed: false,
      role: 'denied',
      reason: 'Địa chỉ Gmail chưa được xác minh.',
    };
  }

  if (user.email === SUPERADMIN_EMAIL) {
    return {
      allowed: true,
      role: 'superadmin',
    };
  }

  const docId = encodeEmailDocId(user.email);
  const dbId = firestoreDatabaseId || '(default)';
  const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(dbId)}/documents/download_grants/${encodeURIComponent(
    docId
  )}`;

  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      return {
        allowed: false,
        role: 'denied',
        reason: `Tài khoản ${user.email} chưa được Superadmin (${SUPERADMIN_EMAIL}) cấp phép tải gói cài đặt.`,
      };
    }

    const docData = (await res.json()) as {
      fields?: {
        active?: { booleanValue?: boolean };
        email?: { stringValue?: string };
      };
    };

    const isActive = docData.fields?.active?.booleanValue === true;
    const grantedEmail = (docData.fields?.email?.stringValue || '').trim().toLowerCase();

    if (isActive && grantedEmail === user.email) {
      return {
        allowed: true,
        role: 'approved_user',
      };
    }

    return {
      allowed: false,
      role: 'denied',
      reason: `Quyền tải của ${user.email} đang bị tạm khóa hoặc chưa được kích hoạt bởi Superadmin.`,
    };
  } catch {
    return {
      allowed: false,
      role: 'denied',
      reason: 'Không thể xác minh quyền tải với cơ sở dữ liệu phân quyền.',
    };
  }
}
