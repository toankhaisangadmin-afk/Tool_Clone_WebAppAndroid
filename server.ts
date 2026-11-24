import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import dns from 'dns/promises';
import net from 'net';
import * as cheerio from 'cheerio';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

const PORT = Number(process.env.PORT) || 3000;
const MAX_HTML_BYTES = 1_500_000;
const FETCH_TIMEOUT_MS = 10_000;

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// ---------------------------------------------------------------------------
// SSRF-Hardened URL & IP Validation
// ---------------------------------------------------------------------------

function isPrivateOrReservedIPv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && parts[2] === 2) return true; // TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a >= 224) return true; // Multicast & Reserved
  return false;
}

function isPrivateOrReservedIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::1' || normalized === '::') return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // fc00::/7 ULA
  if (normalized.startsWith('fe80:')) return true; // link-local
  if (normalized.startsWith('ff')) return true; // multicast
  if (normalized.startsWith('::ffff:')) {
    const mapped = normalized.slice(7);
    if (net.isIPv4(mapped)) return isPrivateOrReservedIPv4(mapped);
  }
  return false;
}

function isBlockedIp(ip: string): boolean {
  const ipVersion = net.isIP(ip);
  if (ipVersion === 4) return isPrivateOrReservedIPv4(ip);
  if (ipVersion === 6) return isPrivateOrReservedIPv6(ip);
  return true;
}

async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('URL không hợp lệ.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Chỉ hỗ trợ giao thức http:// hoặc https://.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('URL không được chứa thông tin đăng nhập.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal'
  ) {
    throw new Error('Không thể truy cập địa chỉ nội bộ hoặc localhost.');
  }

  if (net.isIP(hostname) !== 0) {
    if (isBlockedIp(hostname)) {
      throw new Error('Địa chỉ IP đích thuộc phạm vi nội bộ không được phép.');
    }
    return parsed;
  }

  const records = await dns.lookup(hostname, { all: true }).catch(() => []);
  if (!records.length) {
    throw new Error(`Không thể phân giải tên miền: ${hostname}`);
  }
  for (const record of records) {
    if (isBlockedIp(record.address)) {
      throw new Error('Tên miền phân giải về địa chỉ mạng nội bộ không hợp lệ.');
    }
  }

  return parsed;
}

async function safeFetchHtml(initialUrl: string): Promise<{ finalUrl: string; html: string; status: number }> {
  let currentUrl = initialUrl;
  for (let hop = 0; hop < 4; hop++) {
    const safeUrl = await assertSafePublicUrl(currentUrl);
    const res = await fetch(safeUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7',
      },
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) {
        throw new Error(`Redirect (${res.status}) không có Location header.`);
      }
      currentUrl = new URL(location, safeUrl).toString();
      continue;
    }

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
      return { finalUrl: safeUrl.toString(), html: '', status: res.status };
    }

    const reader = res.body?.getReader();
    if (!reader) {
      return { finalUrl: safeUrl.toString(), html: '', status: res.status };
    }

    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > MAX_HTML_BYTES) {
          chunks.push(value.subarray(0, value.byteLength - (totalBytes - MAX_HTML_BYTES)));
          await reader.cancel().catch(() => {});
          break;
        }
        chunks.push(value);
      }
    }

    const html = Buffer.concat(chunks).toString('utf-8');
    return { finalUrl: safeUrl.toString(), html, status: res.status };
  }

  throw new Error('Quá nhiều chuyển hướng (redirect) từ đường dẫn mục tiêu.');
}

// ---------------------------------------------------------------------------
// Target Parsing & Real Metadata Extraction
// ---------------------------------------------------------------------------

const PACKAGE_ID_REGEX = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/;

interface ParsedTarget {
  kind: 'web' | 'android';
  normalizedUrl: string;
  packageId?: string;
}

function parseUserTarget(rawTarget: string, requestedMode: 'auto' | 'web' | 'android'): ParsedTarget {
  const trimmed = rawTarget.trim();
  if (!trimmed) {
    throw new Error('Vui lòng nhập đường dẫn URL web, link CH Play, hoặc Package ID Android.');
  }

  // Direct Android Package ID like com.duolingo or com.shopee.vn
  if (
    (requestedMode === 'auto' || requestedMode === 'android') &&
    !trimmed.includes('/') &&
    !trimmed.includes(' ') &&
    PACKAGE_ID_REGEX.test(trimmed)
  ) {
    // Check if user actually meant a domain like stripe.com when mode === 'auto'
    const tlds = ['.com', '.vn', '.io', '.app', '.dev', '.org', '.net', '.ai', '.co', '.me', '.xyz'];
    const lower = trimmed.toLowerCase();
    const looksLikeDomain = requestedMode === 'auto' && tlds.some((tld) => lower.endsWith(tld));
    if (!looksLikeDomain) {
      return {
        kind: 'android',
        packageId: trimmed,
        normalizedUrl: `https://play.google.com/store/apps/details?id=${encodeURIComponent(trimmed)}&hl=vi&gl=VN`,
      };
    }
  }

  let candidateUrl = trimmed;
  if (!/^https?:\/\//i.test(candidateUrl)) {
    candidateUrl = `https://${candidateUrl}`;
  }

  let urlObj: URL;
  try {
    urlObj = new URL(candidateUrl);
  } catch {
    throw new Error('Định dạng URL hoặc Package ID không hợp lệ.');
  }

  const isPlayStore =
    urlObj.hostname === 'play.google.com' && urlObj.pathname.includes('/store/apps/details');

  if (isPlayStore || requestedMode === 'android') {
    const pkgId = urlObj.searchParams.get('id');
    if (pkgId && PACKAGE_ID_REGEX.test(pkgId)) {
      return {
        kind: 'android',
        packageId: pkgId,
        normalizedUrl: `https://play.google.com/store/apps/details?id=${encodeURIComponent(pkgId)}&hl=vi&gl=VN`,
      };
    }
    if (requestedMode === 'android') {
      throw new Error(
        'Link CH Play cần có tham số ?id=ten.package (ví dụ: https://play.google.com/store/apps/details?id=com.duolingo).'
      );
    }
  }

  return {
    kind: 'web',
    normalizedUrl: urlObj.toString(),
  };
}

interface ScrapedWebInfo {
  finalUrl: string;
  status: number;
  title: string;
  description: string;
  iconUrl?: string;
  ogImage?: string;
  navLinks: string[];
  headings: string[];
  buttons: string[];
  extractedColors: string[];
  fonts: string[];
  textExcerpt: string;
}

function extractWebDetails(html: string, finalUrl: string, status: number): ScrapedWebInfo {
  if (!html) {
    return {
      finalUrl,
      status,
      title: new URL(finalUrl).hostname,
      description: '',
      navLinks: [],
      headings: [],
      buttons: [],
      extractedColors: [],
      fonts: [],
      textExcerpt: '',
    };
  }

  const $ = cheerio.load(html);
  const baseUrl = new URL(finalUrl);

  const resolveSafeUrl = (val?: string): string | undefined => {
    if (!val) return undefined;
    try {
      const resolved = new URL(val, baseUrl);
      if (resolved.protocol === 'https:' || resolved.protocol === 'http:') {
        return resolved.toString();
      }
    } catch {
      return undefined;
    }
    return undefined;
  };

  const title =
    $('meta[property="og:title"]').attr('content')?.trim() ||
    $('title').first().text().trim() ||
    baseUrl.hostname;

  const description =
    $('meta[name="description"]').attr('content')?.trim() ||
    $('meta[property="og:description"]').attr('content')?.trim() ||
    '';

  const iconHref =
    $('link[rel="apple-touch-icon"]').attr('href') ||
    $('link[rel="icon"]').attr('href') ||
    $('link[rel="shortcut icon"]').attr('href');
  const iconUrl = resolveSafeUrl(iconHref) || `${baseUrl.origin}/favicon.ico`;
  const ogImage = resolveSafeUrl($('meta[property="og:image"]').attr('content'));

  const navLinks = Array.from(
    new Set(
      $('header a, nav a')
        .map((_, el) => $(el).text().replace(/\s+/g, ' ').trim())
        .get()
        .filter((t) => t.length > 0 && t.length <= 36)
    )
  ).slice(0, 12);

  const headings = Array.from(
    new Set(
      $('h1, h2, h3')
        .map((_, el) => $(el).text().replace(/\s+/g, ' ').trim())
        .get()
        .filter((t) => t.length > 1 && t.length <= 140)
    )
  ).slice(0, 20);

  const buttons = Array.from(
    new Set(
      $('button, a[role="button"], .btn, input[type="submit"]')
        .map((_, el) => $(el).text().replace(/\s+/g, ' ').trim() || $(el).attr('value') || '')
        .get()
        .filter((t) => t.length > 0 && t.length <= 40)
    )
  ).slice(0, 15);

  const styleText = $('style')
    .map((_, el) => $(el).text())
    .get()
    .join('\n')
    .concat(
      ' ',
      $('[style]')
        .map((_, el) => $(el).attr('style') || '')
        .get()
        .join(' ')
    );

  const hexMatches = styleText.match(/#[0-9a-fA-F]{6}\b/g) || [];
  const colorCounts = new Map<string, number>();
  for (const hex of hexMatches) {
    const upper = hex.toUpperCase();
    if (upper !== '#FFFFFF' && upper !== '#000000') {
      colorCounts.set(upper, (colorCounts.get(upper) || 0) + 1);
    }
  }
  const themeColor = $('meta[name="theme-color"]').attr('content');
  if (themeColor && /^#[0-9a-fA-F]{6}$/.test(themeColor.trim())) {
    colorCounts.set(themeColor.trim().toUpperCase(), 999);
  }
  const extractedColors = Array.from(colorCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([hex]) => hex);

  const fonts: string[] = [];
  $('link[href*="fonts.googleapis.com"]').each((_, el) => {
    const href = $(el).attr('href');
    if (href) {
      const famMatches = [...href.matchAll(/family=([^:&]+)/g)];
      for (const m of famMatches) {
        fonts.push(decodeURIComponent(m[1]).replace(/\+/g, ' '));
      }
    }
  });

  $('script, style, noscript, svg').remove();
  const textExcerpt = $('body').text().replace(/\s+/g, ' ').trim().slice(0, 5500);

  return {
    finalUrl,
    status,
    title,
    description,
    iconUrl,
    ogImage,
    navLinks,
    headings,
    buttons,
    extractedColors,
    fonts: Array.from(new Set(fonts)).slice(0, 5),
    textExcerpt,
  };
}

interface ScrapedPlayAppInfo {
  packageId: string;
  playUrl: string;
  title: string;
  developer: string;
  category: string;
  rating: string;
  downloads: string;
  description: string;
  iconUrl?: string;
  screenshots: string[];
  extractedColors: string[];
  rawTextExcerpt: string;
}

function extractPlayStoreDetails(html: string, packageId: string, playUrl: string): ScrapedPlayAppInfo {
  if (!html) {
    return {
      packageId,
      playUrl,
      title: packageId,
      developer: 'Google Play Developer',
      category: 'Android App',
      rating: '',
      downloads: '',
      description: '',
      screenshots: [],
      extractedColors: [],
      rawTextExcerpt: '',
    };
  }

  const $ = cheerio.load(html);

  const ogTitle = $('meta[property="og:title"]').attr('content')?.trim() || '';
  const h1Title = $('h1').first().text().trim();
  const title =
    h1Title ||
    ogTitle.replace(/\s*-\s*(Apps on Google Play|Ứng dụng trên Google Play)$/i, '').trim() ||
    packageId;

  const description =
    $('[data-g-id="description"]').text().trim() ||
    $('meta[name="description"]').attr('content')?.trim() ||
    $('meta[property="og:description"]').attr('content')?.trim() ||
    '';

  const developer =
    $('a[href*="/store/apps/dev"]').first().text().trim() ||
    $('a[href*="/store/apps/developer"]').first().text().trim() ||
    '';

  const category =
    $('a[href*="/store/apps/category/"]').first().text().trim() || 'Android Application';

  const iconUrl =
    $('img[alt="Icon image"], img[alt*="biểu tượng"]').first().attr('src') ||
    $('meta[property="og:image"]').attr('content') ||
    undefined;

  const screenshots = Array.from(
    new Set(
      $('img[alt="Screenshot image"], img[alt*="Ảnh chụp màn hình"]')
        .map((_, el) => $(el).attr('src'))
        .get()
        .filter((s): s is string => Boolean(s && s.startsWith('https://')))
    )
  ).slice(0, 5);

  const bodyText = $('body').text().replace(/\s+/g, ' ').trim();
  const ratingMatch = bodyText.match(/(\d[.,]\d)\s*(?:star|sao)/i);
  const dlMatch = bodyText.match(/(\d+[KMB+TrN]+\+?)\s*(?:Downloads|Lượt tải xuống)/i);

  return {
    packageId,
    playUrl,
    title,
    developer,
    category,
    rating: ratingMatch ? ratingMatch[1] : '',
    downloads: dlMatch ? dlMatch[1] : '',
    description: description.slice(0, 3000),
    iconUrl: iconUrl?.startsWith('https://') ? iconUrl : undefined,
    screenshots,
    extractedColors: [],
    rawTextExcerpt: bodyText.slice(0, 4500),
  };
}

// ---------------------------------------------------------------------------
// Gemini Synthesis Helpers
// ---------------------------------------------------------------------------

async function fetchGroundedResearch(targetDesc: string): Promise<string> {
  try {
    const res = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Hãy tìm kiếm và tóm tắt chi tiết cấu trúc giao diện, bảng màu chủ đạo, các màn hình/section chính, tính năng tương tác, font chữ và nội dung thực tế của dự án/ứng dụng sau để phục vụ việc clone mã nguồn trung thực: ${targetDesc}`,
      config: {
        tools: [{ urlContext: {} }, { googleSearch: {} }],
      },
    });
    return res.text || '';
  } catch (err) {
    console.warn('Grounded research fallback skipped:', err instanceof Error ? err.message : err);
    return '';
  }
}

const cloneResponseSchema = {
  type: Type.OBJECT,
  properties: {
    sourceMeta: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        subtitle: { type: Type.STRING },
        developerOrDomain: { type: Type.STRING },
        categoryOrType: { type: Type.STRING },
        rating: { type: Type.STRING },
        downloads: { type: Type.STRING },
        extractedColors: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
      required: ['title', 'subtitle', 'developerOrDomain', 'categoryOrType', 'extractedColors'],
    },
    blueprint: {
      type: Type.OBJECT,
      properties: {
        architectureSummary: { type: Type.STRING },
        designTokens: {
          type: Type.OBJECT,
          properties: {
            colors: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  hex: { type: Type.STRING },
                  usage: { type: Type.STRING },
                },
                required: ['name', 'hex', 'usage'],
              },
            },
            fonts: { type: Type.ARRAY, items: { type: Type.STRING } },
            layoutPattern: { type: Type.STRING },
          },
          required: ['colors', 'fonts', 'layoutPattern'],
        },
        modules: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              role: { type: Type.STRING },
              details: { type: Type.STRING },
            },
            required: ['name', 'role', 'details'],
          },
        },
        featuresImplemented: { type: Type.ARRAY, items: { type: Type.STRING } },
        setupSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: [
        'architectureSummary',
        'designTokens',
        'modules',
        'featuresImplemented',
        'setupSteps',
      ],
    },
    files: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          path: { type: Type.STRING },
          language: { type: Type.STRING },
          content: { type: Type.STRING },
        },
        required: ['path', 'language', 'content'],
      },
    },
    previewHtml: {
      type: Type.STRING,
      description:
        'A complete, self-contained HTML5 document using Tailwind CSS CDN (<script src="https://cdn.tailwindcss.com"></script>) and inline vanilla JS so the cloned web app or Android app interactive mobile prototype runs immediately in an iframe.',
    },
  },
  required: ['sourceMeta', 'blueprint', 'files', 'previewHtml'],
};

function getStackInstruction(kind: 'web' | 'android', outputStack: string): string {
  if (kind === 'android') {
    if (outputStack === 'kotlin-xml') {
      return `Generate a clean, production-structured Android Kotlin + XML Views project (5 to 7 key files):
- settings.gradle.kts
- app/build.gradle.kts
- app/src/main/AndroidManifest.xml
- app/src/main/res/layout/activity_main.xml
- app/src/main/res/values/colors.xml
- app/src/main/java/com/clone/app/MainActivity.kt
- app/src/main/java/com/clone/app/ui/HomeFragment.kt
AND generate \`previewHtml\` as an interactive mobile-first Material 3 HTML5 prototype matching the cloned CH Play app's exact screens, bottom navigation tabs, interactive lists/cards, search/filter, and visual palette so the user can test every screen live inside the mobile device frame.`;
    }
    return `Generate a clean, production-structured Android Kotlin + Jetpack Compose (Material 3) project (6 to 8 key files):
- settings.gradle.kts
- app/build.gradle.kts
- app/src/main/AndroidManifest.xml
- app/src/main/java/com/clone/app/ui/theme/Color.kt
- app/src/main/java/com/clone/app/ui/theme/Theme.kt
- app/src/main/java/com/clone/app/MainActivity.kt
- app/src/main/java/com/clone/app/ui/screens/HomeScreen.kt
- app/src/main/java/com/clone/app/ui/screens/DetailScreen.kt
AND generate \`previewHtml\` as an interactive mobile-first Material 3 HTML5 prototype matching the cloned CH Play app's exact screens, bottom navigation tabs, interactive lists/cards, search/filter, and visual palette so the user can test every screen live inside the mobile device frame.`;
  }

  if (outputStack === 'html-tailwind') {
    return `Generate a complete multi-file static web clone (4 to 5 files):
- index.html (complete, production-grade HTML5 with Tailwind CSS CDN + Google Fonts + interactive JS)
- styles/custom.css
- scripts/app.js
- README.md
AND set \`previewHtml\` to the full self-contained HTML5 document (combining the styles and interactive scripts cleanly so it works standalone in an iframe).`;
  }

  return `Generate a complete Vite + React + TypeScript + Tailwind CSS project (6 to 8 files):
- package.json
- index.html
- src/index.css
- src/App.tsx
- src/components/Navbar.tsx
- src/components/HeroSection.tsx
- src/components/MainWorkspace.tsx
- src/data/mockData.ts (grounded in the real target's domain content)
AND generate \`previewHtml\` as a complete, standalone HTML5 document with Tailwind CSS CDN (<script src="https://cdn.tailwindcss.com"></script>), Google Fonts, and clean vanilla JS interactivity that faithfully renders the exact same cloned web interface and interactive controls immediately inside a sandboxed iframe.`;
}

function cleanJsonResponse(text: string | undefined): string {
  if (!text) return '{}';
  let cleaned = text.trim();
  if (cleaned.startsWith('```json')) {
    cleaned = cleaned.slice(7);
  } else if (cleaned.startsWith('```')) {
    cleaned = cleaned.slice(3);
  }
  if (cleaned.endsWith('```')) {
    cleaned = cleaned.slice(0, -3);
  }
  return cleaned.trim();
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return {
      status: 403,
      message: 'API Key Gemini không hợp lệ hoặc chưa được cấu hình trong Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'Hệ thống đang vượt giới hạn lượt gọi API tạm thời. Vui lòng thử lại sau ít giây.',
    };
  }
  return {
    status: 500,
    message: raw || 'Đã xảy ra lỗi khi phân tích và tạo mã nguồn clone.',
  };
}

// ---------------------------------------------------------------------------
// Express App & API Routes
// ---------------------------------------------------------------------------

const app = express();
app.use(express.json({ limit: '4mb' }));

app.post('/api/clone', async (req, res) => {
  try {
    const { target, mode = 'auto', outputStack, customNotes = '' } = req.body || {};
    if (typeof target !== 'string' || !target.trim()) {
      res.status(400).json({ error: 'Thiếu đường dẫn URL hoặc Package ID mục tiêu.' });
      return;
    }

    const parsed = parseUserTarget(target, mode);
    const resolvedStack =
      outputStack ||
      (parsed.kind === 'android' ? 'kotlin-compose' : 'react-tailwind');

    let extractionMethod: 'live-scrape' | 'grounded-search' | 'hybrid' = 'live-scrape';
    let scrapedSummary = '';
    let iconUrl: string | undefined;
    let extractedColors: string[] = [];

    if (parsed.kind === 'web') {
      let webInfo: ScrapedWebInfo | null = null;
      try {
        const fetched = await safeFetchHtml(parsed.normalizedUrl);
        webInfo = extractWebDetails(fetched.html, fetched.finalUrl, fetched.status);
        iconUrl = webInfo.iconUrl;
        extractedColors = webInfo.extractedColors;
      } catch (fetchErr) {
        console.warn('Direct web fetch warning:', fetchErr instanceof Error ? fetchErr.message : fetchErr);
      }

      const hasRichHtml = webInfo && webInfo.textExcerpt.length > 350 && webInfo.status < 400;
      let groundedInfo = '';
      if (!hasRichHtml) {
        extractionMethod = webInfo && webInfo.title ? 'hybrid' : 'grounded-search';
        groundedInfo = await fetchGroundedResearch(parsed.normalizedUrl);
      }

      scrapedSummary = `TARGET TYPE: WEB PROJECT
URL: ${webInfo?.finalUrl || parsed.normalizedUrl}
TITLE: ${webInfo?.title || parsed.normalizedUrl}
DESCRIPTION: ${webInfo?.description || 'N/A'}
NAV LINKS: ${webInfo?.navLinks.join(' | ') || 'N/A'}
HEADINGS: ${webInfo?.headings.join(' | ') || 'N/A'}
BUTTONS / CTAs: ${webInfo?.buttons.join(' | ') || 'N/A'}
DETECTED HEX COLORS: ${webInfo?.extractedColors.join(', ') || 'N/A'}
DETECTED FONTS: ${webInfo?.fonts.join(', ') || 'N/A'}
PAGE TEXT EXCERPT:
${webInfo?.textExcerpt || 'N/A'}

ADDITIONAL GROUNDED CONTEXT:
${groundedInfo || 'None needed'}`;
    } else {
      // Android CH Play app
      const pkgId = parsed.packageId!;
      let playInfo: ScrapedPlayAppInfo | null = null;
      try {
        const fetched = await safeFetchHtml(parsed.normalizedUrl);
        playInfo = extractPlayStoreDetails(fetched.html, pkgId, parsed.normalizedUrl);
        iconUrl = playInfo.iconUrl;
        extractedColors = playInfo.extractedColors;
      } catch (fetchErr) {
        console.warn('Play Store fetch warning:', fetchErr instanceof Error ? fetchErr.message : fetchErr);
      }

      const hasRichPlayData = playInfo && playInfo.description.length > 180 && playInfo.title !== pkgId;
      let groundedInfo = '';
      if (!hasRichPlayData) {
        extractionMethod = playInfo && playInfo.title !== pkgId ? 'hybrid' : 'grounded-search';
        groundedInfo = await fetchGroundedResearch(
          `Google Play Store Android App "${pkgId}" (${parsed.normalizedUrl})`
        );
      }

      scrapedSummary = `TARGET TYPE: ANDROID APP (GOOGLE PLAY / CH PLAY)
PACKAGE ID: ${pkgId}
PLAY STORE URL: ${parsed.normalizedUrl}
APP TITLE: ${playInfo?.title || pkgId}
DEVELOPER: ${playInfo?.developer || 'Unknown'}
CATEGORY: ${playInfo?.category || 'Android App'}
RATING: ${playInfo?.rating || 'N/A'}
DOWNLOADS: ${playInfo?.downloads || 'N/A'}
DESCRIPTION:
${playInfo?.description || 'N/A'}

RAW PAGE EXCERPT:
${playInfo?.rawTextExcerpt || 'N/A'}

ADDITIONAL GROUNDED CONTEXT:
${groundedInfo || 'None needed'}`;
    }

    const prompt = `You are a Principal Full-Stack & Mobile Reverse-Engineering Architect.
Analyze the target source data below and build a faithful, high-craft, working clone project.

${scrapedSummary}

USER CUSTOM NOTES / EMPHASIS:
${customNotes ? customNotes : 'Clone faithfully with clean UI, authentic content, working interactive controls, and crisp responsive layout.'}

OUTPUT STACK SPECIFICATION:
${getStackInstruction(parsed.kind, resolvedStack)}

CRITICAL QUALITY RULES:
1. \`previewHtml\` MUST be a complete, valid, self-contained HTML5 document (\`<!DOCTYPE html>...\`) with \`<script src="https://cdn.tailwindcss.com"></script>\`, Google Fonts, inline SVG icons, and real working JavaScript interactivity (tab switching, search/filtering, modals, state updates) so it renders flawlessly in a sandboxed iframe.
2. NEVER use broken external placeholder URLs like \`images.unsplash.com\`, \`picsum.photos\`, or \`via.placeholder.com\` inside \`previewHtml\` or generated code. Use crisp inline SVG illustrations, CSS gradients, geometric UI cards, or clean typography instead.
3. Keep all blueprint descriptions, \`architectureSummary\`, \`featuresImplemented\`, and \`setupSteps\` in natural Vietnamese (technical symbols/identifiers like React, Kotlin, Jetpack Compose remain standard).
4. Ensure generated code files are complete, clean, idiomatic, and directly usable — zero TODO placeholders or truncated files.
5. In \`sourceMeta.extractedColors\`, return 4 to 6 accurate hex color codes representing the cloned product's palette.`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: cloneResponseSchema,
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
      },
    });

    const parsedJson = JSON.parse(cleanJsonResponse(response.text));

    const mergedColors =
      parsedJson.sourceMeta?.extractedColors?.length > 0
        ? parsedJson.sourceMeta.extractedColors
        : extractedColors;

    const now = new Date().toISOString();
    const project = {
      id: `clone_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      createdAt: now,
      updatedAt: now,
      inputTarget: target.trim(),
      outputStack: resolvedStack,
      sourceMeta: {
        detectedKind: parsed.kind,
        title: parsedJson.sourceMeta?.title || parsed.packageId || parsed.normalizedUrl,
        subtitle: parsedJson.sourceMeta?.subtitle || '',
        sourceUrl: parsed.normalizedUrl,
        packageId: parsed.packageId,
        developerOrDomain:
          parsedJson.sourceMeta?.developerOrDomain ||
          (parsed.kind === 'android' ? parsed.packageId! : new URL(parsed.normalizedUrl).hostname),
        categoryOrType: parsedJson.sourceMeta?.categoryOrType || (parsed.kind === 'android' ? 'Android App' : 'Web App'),
        iconUrl,
        rating: parsedJson.sourceMeta?.rating || '',
        downloads: parsedJson.sourceMeta?.downloads || '',
        extractedColors: mergedColors,
        extractionMethod,
      },
      blueprint: parsedJson.blueprint,
      files: parsedJson.files || [],
      previewHtml: parsedJson.previewHtml || '<!DOCTYPE html><html><body><p>Không có dữ liệu xem trước.</p></body></html>',
    };

    res.json({ project });
  } catch (err) {
    console.error('Clone route error:', err);
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

const refineResponseSchema = {
  type: Type.OBJECT,
  properties: {
    files: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          path: { type: Type.STRING },
          language: { type: Type.STRING },
          content: { type: Type.STRING },
        },
        required: ['path', 'language', 'content'],
      },
    },
    previewHtml: { type: Type.STRING },
    featuresImplemented: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
  },
  required: ['files', 'previewHtml', 'featuresImplemented'],
};

app.post('/api/refine', async (req, res) => {
  try {
    const { project, instruction } = req.body || {};
    if (!project || typeof instruction !== 'string' || !instruction.trim()) {
      res.status(400).json({ error: 'Thiếu dữ liệu dự án hoặc yêu cầu chỉnh sửa.' });
      return;
    }

    const filesDigest = (project.files || [])
      .map((f: { path: string; content: string }) => `--- ${f.path} ---\n${f.content.slice(0, 3500)}`)
      .join('\n\n');

    const prompt = `You are updating an existing cloned ${project.sourceMeta?.detectedKind === 'android' ? 'Android' : 'Web'} project (${project.sourceMeta?.title}) using stack "${project.outputStack}".

USER REFINEMENT INSTRUCTION:
${instruction.trim()}

CURRENT PROJECT FILES:
${filesDigest}

CURRENT PREVIEW HTML:
${(project.previewHtml || '').slice(0, 14000)}

TASK:
Apply the user's requested changes cleanly across BOTH the source code \`files\` array AND the \`previewHtml\` document so the live preview and downloadable codebase stay completely synchronized. Preserve existing working functionality and never use broken external image placeholders (like unsplash.com or picsum.photos). Return the complete updated files, previewHtml, and updated featuresImplemented list (in Vietnamese).`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: refineResponseSchema,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });

    const parsedJson = JSON.parse(cleanJsonResponse(response.text));

    const updatedProject = {
      ...project,
      updatedAt: new Date().toISOString(),
      files: parsedJson.files?.length ? parsedJson.files : project.files,
      previewHtml: parsedJson.previewHtml || project.previewHtml,
      blueprint: {
        ...project.blueprint,
        featuresImplemented: parsedJson.featuresImplemented?.length
          ? parsedJson.featuresImplemented
          : project.blueprint.featuresImplemented,
      },
    };

    res.json({ project: updatedProject });
  } catch (err) {
    console.error('Refine route error:', err);
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// ---------------------------------------------------------------------------
// Vite Dev Middleware / Static Production Serving
// ---------------------------------------------------------------------------

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Repokit server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
