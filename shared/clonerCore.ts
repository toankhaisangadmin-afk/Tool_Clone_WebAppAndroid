import * as cheerio from 'cheerio';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import type {
  CloneProject,
  ExtractedDataBundle,
  OutputStack,
  TargetMode,
} from '../src/types/clone.ts';

const MAX_HTML_BYTES = 1_500_000;
const FETCH_TIMEOUT_MS = 10_000;
const PACKAGE_ID_REGEX = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/;

export type HostSafetyValidator = (url: URL) => Promise<void>;

// ---------------------------------------------------------------------------
// Cross-Runtime SSRF-Hardened URL Parsing (Node.js + Cloudflare Workers)
// ---------------------------------------------------------------------------

function isIpv4Literal(host: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
}

function isBlockedLiteralIp(host: string): boolean {
  const clean = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (clean === '::1' || clean === '::' || clean.startsWith('fe80:') || clean.startsWith('fc') || clean.startsWith('fd')) {
    return true;
  }
  if (clean.startsWith('::ffff:')) {
    const mapped = clean.slice(7);
    if (isIpv4Literal(mapped)) return isBlockedLiteralIp(mapped);
  }
  if (!isIpv4Literal(clean)) return false;
  const parts = clean.split('.').map(Number);
  if (parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

export async function assertBasicSafeUrl(
  rawUrl: string,
  extraValidator?: HostSafetyValidator
): Promise<URL> {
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
    hostname === 'metadata.google.internal' ||
    isBlockedLiteralIp(hostname)
  ) {
    throw new Error('Không thể truy cập địa chỉ nội bộ hoặc localhost.');
  }

  if (extraValidator) {
    await extraValidator(parsed);
  }

  return parsed;
}

export async function safeFetchHtml(
  initialUrl: string,
  extraValidator?: HostSafetyValidator
): Promise<{ finalUrl: string; html: string; status: number }> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop < 4; hop++) {
    const safeUrl = await assertBasicSafeUrl(currentUrl, extraValidator);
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

    const decoder = new TextDecoder('utf-8');
    let html = '';
    for (const chunk of chunks) {
      html += decoder.decode(chunk, { stream: true });
    }
    html += decoder.decode();

    return { finalUrl: safeUrl.toString(), html, status: res.status };
  }

  throw new Error('Quá nhiều chuyển hướng (redirect) từ đường dẫn mục tiêu.');
}

async function safeFetchSmallTextAsset(
  initialUrl: string,
  maxBytes = 180_000,
  extraValidator?: HostSafetyValidator
): Promise<string | null> {
  try {
    const safeUrl = await assertBasicSafeUrl(initialUrl, extraValidator);
    const res = await fetch(safeUrl.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(4500),
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/css,application/javascript,application/json,text/plain,*/*;q=0.8',
      },
    });
    if (!res.ok) return null;
    const finalParsed = await assertBasicSafeUrl(res.url || safeUrl.toString(), extraValidator);
    if (!finalParsed) return null;

    const reader = res.body?.getReader();
    if (!reader) return null;
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          chunks.push(value.subarray(0, value.byteLength - (total - maxBytes)));
          await reader.cancel().catch(() => {});
          break;
        }
        chunks.push(value);
      }
    }
    const decoder = new TextDecoder('utf-8');
    let text = '';
    for (const chunk of chunks) {
      text += decoder.decode(chunk, { stream: true });
    }
    text += decoder.decode();
    return text;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Target Parsing & Full Data Extraction
// ---------------------------------------------------------------------------

export interface ParsedTarget {
  kind: 'web' | 'android';
  normalizedUrl: string;
  packageId?: string;
}

export function parseUserTarget(
  rawTarget: string,
  requestedMode: TargetMode
): ParsedTarget {
  const trimmed = rawTarget.trim();
  if (!trimmed) {
    throw new Error('Vui lòng nhập đường dẫn URL web, link CH Play, hoặc Package ID Android.');
  }

  if (
    (requestedMode === 'auto' || requestedMode === 'android') &&
    !trimmed.includes('/') &&
    !trimmed.includes(' ') &&
    PACKAGE_ID_REGEX.test(trimmed)
  ) {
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
  language: string;
  iconUrl?: string;
  ogImage?: string;
  navItems: Array<{ label: string; href: string }>;
  headings: string[];
  buttons: string[];
  extractedColors: string[];
  fonts: string[];
  mediaUrls: string[];
  jsonLdSummary: string[];
  sections: Array<{ heading: string; summary: string }>;
  textExcerpt: string;
  scriptUrls: string[];
  stylesheetUrls: string[];
  manifestUrl?: string;
  importMapText?: string;
  hydrationSummary: string;
  frameworkHints: string[];
  discoveredRoutes: string[];
}

function extractWebDetails(html: string, finalUrl: string, status: number): ScrapedWebInfo {
  const baseUrl = new URL(finalUrl);
  if (!html) {
    return {
      finalUrl,
      status,
      title: baseUrl.hostname,
      description: '',
      language: 'vi',
      navItems: [],
      headings: [],
      buttons: [],
      extractedColors: [],
      fonts: [],
      mediaUrls: [],
      jsonLdSummary: [],
      sections: [],
      textExcerpt: '',
      scriptUrls: [],
      stylesheetUrls: [],
      hydrationSummary: '',
      frameworkHints: [],
      discoveredRoutes: [],
    };
  }

  const $ = cheerio.load(html);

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

  const language = $('html').attr('lang')?.trim() || 'auto';

  const iconHref =
    $('link[rel="apple-touch-icon"]').attr('href') ||
    $('link[rel="icon"]').attr('href') ||
    $('link[rel="shortcut icon"]').attr('href');
  const iconUrl = resolveSafeUrl(iconHref) || `${baseUrl.origin}/favicon.ico`;
  const ogImage = resolveSafeUrl($('meta[property="og:image"]').attr('content'));

  const seenNav = new Set<string>();
  const navItems: Array<{ label: string; href: string }> = [];
  $('header a, nav a').each((_, el) => {
    const label = $(el).text().replace(/\s+/g, ' ').trim();
    const href = resolveSafeUrl($(el).attr('href')) || '#';
    if (label && label.length <= 40 && !seenNav.has(label) && navItems.length < 15) {
      seenNav.add(label);
      navItems.push({ label, href });
    }
  });

  const headings = Array.from(
    new Set(
      $('h1, h2, h3')
        .map((_, el) => $(el).text().replace(/\s+/g, ' ').trim())
        .get()
        .filter((t) => t.length > 1 && t.length <= 160)
    )
  ).slice(0, 25);

  const buttons = Array.from(
    new Set(
      $('button, a[role="button"], .btn, input[type="submit"]')
        .map((_, el) => $(el).text().replace(/\s+/g, ' ').trim() || $(el).attr('value') || '')
        .get()
        .filter((t) => t.length > 0 && t.length <= 40)
    )
  ).slice(0, 18);

  const mediaUrls = Array.from(
    new Set(
      [
        ogImage,
        ...$('img')
          .map((_, el) => resolveSafeUrl($(el).attr('src') || $(el).attr('data-src')))
          .get(),
      ].filter((u): u is string => Boolean(u))
    )
  ).slice(0, 20);

  const jsonLdSummary: string[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).text().trim();
    if (raw && jsonLdSummary.length < 5) {
      jsonLdSummary.push(raw.slice(0, 800));
    }
  });

  const sections: Array<{ heading: string; summary: string }> = [];
  $('section, article, main > div').each((_, el) => {
    if (sections.length >= 10) return;
    const h = $(el).find('h1, h2, h3').first().text().replace(/\s+/g, ' ').trim();
    const p = $(el).find('p').first().text().replace(/\s+/g, ' ').trim();
    if (h && p && h.length <= 120) {
      sections.push({ heading: h, summary: p.slice(0, 260) });
    }
  });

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

  // REA-inspired technical bundle & hydration discovery (before stripping scripts/styles)
  const scriptUrls = Array.from(
    new Set(
      $('script[src]')
        .map((_, el) => resolveSafeUrl($(el).attr('src')))
        .get()
        .filter((u): u is string => Boolean(u))
    )
  ).slice(0, 16);

  const stylesheetUrls = Array.from(
    new Set(
      $('link[rel="stylesheet"]')
        .map((_, el) => resolveSafeUrl($(el).attr('href')))
        .get()
        .filter((u): u is string => Boolean(u))
    )
  ).slice(0, 6);

  const manifestUrl = resolveSafeUrl($('link[rel="manifest"]').attr('href'));
  const importMapText = $('script[type="importmap"]').first().text().trim().slice(0, 2000) || undefined;

  const nextDataRaw = $('script#__NEXT_DATA__').first().text().trim();
  const nuxtMatch = html.match(/window\.__NUXT__\s*=\s*(\{[\s\S]{0,1600})/);
  const hydrationParts: string[] = [];
  if (nextDataRaw) {
    hydrationParts.push(`__NEXT_DATA__: ${nextDataRaw.slice(0, 2200)}`);
  }
  if (nuxtMatch?.[1]) {
    hydrationParts.push(`__NUXT__: ${nuxtMatch[1].slice(0, 1200)}`);
  }

  const frameworkHints = new Set<string>();
  if (nextDataRaw || html.includes('/_next/')) frameworkHints.add('Next.js');
  if (nuxtMatch || html.includes('/_nuxt/')) frameworkHints.add('Nuxt');
  if (html.includes('data-reactroot') || nextDataRaw || scriptUrls.some((s) => /react/i.test(s))) {
    frameworkHints.add('React');
  }
  if (scriptUrls.some((s) => /assets\/index-|\.vite/i.test(s))) frameworkHints.add('Vite');
  if (html.includes('astro-island')) frameworkHints.add('Astro');
  if (html.includes('wp-content')) frameworkHints.add('WordPress');
  if (styleText.includes('--tw-') || html.includes('tailwind')) frameworkHints.add('Tailwind CSS');
  if (importMapText) frameworkHints.add('ES Import Map');

  const routeSet = new Set<string>();
  $('a[href]').each((_, el) => {
    const rawHref = $(el).attr('href');
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:')) {
      return;
    }
    try {
      const resolved = new URL(rawHref, baseUrl);
      if (resolved.origin === baseUrl.origin && resolved.pathname && resolved.pathname !== '/') {
        routeSet.add(resolved.pathname);
      }
    } catch {
      // ignore invalid link
    }
  });

  $('script, style, noscript, svg').remove();
  const textExcerpt = $('body').text().replace(/\s+/g, ' ').trim().slice(0, 6500);

  return {
    finalUrl,
    status,
    title,
    description,
    language,
    iconUrl,
    ogImage,
    navItems,
    headings,
    buttons,
    extractedColors,
    fonts: Array.from(new Set(fonts)).slice(0, 6),
    mediaUrls,
    jsonLdSummary,
    sections,
    textExcerpt,
    scriptUrls,
    stylesheetUrls,
    manifestUrl,
    importMapText,
    hydrationSummary: hydrationParts.join('\n').slice(0, 2600),
    frameworkHints: Array.from(frameworkHints),
    discoveredRoutes: Array.from(routeSet).slice(0, 20),
  };
}

interface TechnicalBundleInspection {
  extraColors: string[];
  extraFonts: string[];
  cssVariables: Record<string, string>;
  stylesheetsInspected: number;
  sourceMapFilesFound: number;
  recoveredSourcePaths: string[];
  manifestSummary: string;
  limitations: string[];
}

async function inspectWebTechnicalBundle(
  webInfo: ScrapedWebInfo,
  baseUrlStr: string,
  extraValidator?: HostSafetyValidator
): Promise<TechnicalBundleInspection> {
  const baseOrigin = new URL(baseUrlStr).origin;
  const cssVariables: Record<string, string> = {};
  const extraColors = new Set<string>();
  const extraFonts = new Set<string>();
  const recoveredSourcePaths = new Set<string>();
  const limitations: string[] = [];
  let stylesheetsInspected = 0;
  let sourceMapFilesFound = 0;
  let manifestSummary = '';

  // 1. Inspect up to 2 same-origin stylesheets for real design tokens & CSS vars
  const sameOriginCss = webInfo.stylesheetUrls
    .filter((u) => {
      try {
        return new URL(u).origin === baseOrigin;
      } catch {
        return false;
      }
    })
    .slice(0, 2);

  for (const cssUrl of sameOriginCss) {
    const cssText = await safeFetchSmallTextAsset(cssUrl, 160_000, extraValidator);
    if (!cssText) continue;
    stylesheetsInspected += 1;

    for (const m of cssText.matchAll(/(--[a-zA-Z0-9_-]{2,40})\s*:\s*([^;}{]{1,80});/g)) {
      if (Object.keys(cssVariables).length < 24) {
        cssVariables[m[1]] = m[2].trim();
      }
    }
    for (const m of cssText.matchAll(/#[0-9a-fA-F]{6}\b/g)) {
      const hex = m[0].toUpperCase();
      if (hex !== '#FFFFFF' && hex !== '#000000' && extraColors.size < 10) {
        extraColors.add(hex);
      }
    }
    for (const m of cssText.matchAll(/font-family\s*:\s*([^;}{]{3,90})/gi)) {
      const firstFam = m[1].split(',')[0]?.replace(/["']/g, '').trim();
      if (firstFam && !/^(inherit|initial|sans-serif|serif|monospace|system-ui)$/i.test(firstFam)) {
        extraFonts.add(firstFam);
      }
    }
  }

  // 2. Check Web App Manifest if present
  if (webInfo.manifestUrl) {
    const manifestText = await safeFetchSmallTextAsset(webInfo.manifestUrl, 40_000, extraValidator);
    if (manifestText) {
      manifestSummary = manifestText.slice(0, 800);
      try {
        const parsed = JSON.parse(manifestText) as { theme_color?: string; background_color?: string };
        if (parsed.theme_color && /^#[0-9a-fA-F]{6}$/.test(parsed.theme_color)) {
          extraColors.add(parsed.theme_color.toUpperCase());
        }
        if (parsed.background_color && /^#[0-9a-fA-F]{6}$/.test(parsed.background_color)) {
          extraColors.add(parsed.background_color.toUpperCase());
        }
      } catch {
        // ignore non-json manifest
      }
    }
  }

  // 3. REA-inspired source-map discovery on up to 2 same-origin JS bundles
  const sameOriginScripts = webInfo.scriptUrls
    .filter((u) => {
      try {
        return new URL(u).origin === baseOrigin;
      } catch {
        return false;
      }
    })
    .slice(0, 2);

  for (const scriptUrl of sameOriginScripts) {
    const jsHead = await safeFetchSmallTextAsset(scriptUrl, 120_000, extraValidator);
    if (!jsHead) continue;
    const mapMatch = jsHead.match(/[#@]\s*sourceMappingURL=([^\s*]+)/);
    let mapUrl: string | null = null;
    if (mapMatch?.[1] && !mapMatch[1].startsWith('data:')) {
      try {
        mapUrl = new URL(mapMatch[1].trim(), scriptUrl).toString();
      } catch {
        mapUrl = null;
      }
    } else if (scriptUrl.endsWith('.js') || scriptUrl.endsWith('.mjs')) {
      mapUrl = `${scriptUrl}.map`;
    }

    if (mapUrl) {
      const mapText = await safeFetchSmallTextAsset(mapUrl, 220_000, extraValidator);
      if (mapText && mapText.includes('"sources"')) {
        sourceMapFilesFound += 1;
        const srcArrayMatch = mapText.match(/"sources"\s*:\s*\[([^\]]{1,6000})\]/);
        if (srcArrayMatch?.[1]) {
          for (const item of srcArrayMatch[1].matchAll(/"([^"]{2,140})"/g)) {
            const p = item[1].replace(/^(\.\.\/)+|^webpack:\/\/\/?/, '');
            if (!p.includes('node_modules') && recoveredSourcePaths.size < 25) {
              recoveredSourcePaths.add(p);
            }
          }
        }
      }
    }
  }

  if (sourceMapFilesFound === 0 && webInfo.scriptUrls.length > 0) {
    limitations.push('Trang đích không công khai source-map (.map); cấu trúc module được suy luận từ DOM và bundle.');
  }
  if (webInfo.textExcerpt.length < 300) {
    limitations.push('Nội dung HTML tĩnh hạn chế (SPA render phía client); đã bổ sung tìm kiếm tăng cường.');
  }

  return {
    extraColors: Array.from(extraColors),
    extraFonts: Array.from(extraFonts).slice(0, 6),
    cssVariables,
    stylesheetsInspected,
    sourceMapFilesFound,
    recoveredSourcePaths: Array.from(recoveredSourcePaths),
    manifestSummary,
    limitations,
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
  rawTextExcerpt: string;
}

function extractPlayStoreDetails(
  html: string,
  packageId: string,
  playUrl: string
): ScrapedPlayAppInfo {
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
  ).slice(0, 8);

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
    description: description.slice(0, 3500),
    iconUrl: iconUrl?.startsWith('https://') ? iconUrl : undefined,
    screenshots,
    rawTextExcerpt: bodyText.slice(0, 5000),
  };
}

// ---------------------------------------------------------------------------
// Gemini Synthesis & Structured Extraction
// ---------------------------------------------------------------------------

function normalizeApiKey(raw?: string): string {
  if (!raw) return '';
  let trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function createAiClient(apiKey?: string): GoogleGenAI {
  const cleanedKey = normalizeApiKey(apiKey);
  if (!cleanedKey) {
    throw new Error(
      'GEMINI_API_KEY chưa được cấu hình ở môi trường Runtime của máy chủ. Trên Cloudflare Worker hãy thêm vào Settings → Variables and Secrets (không phải Build variables) rồi bấm Deploy; trên AI Studio hãy thêm vào Settings → Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey: cleanedKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function fetchGroundedResearch(ai: GoogleGenAI, targetDesc: string): Promise<string> {
  try {
    const res = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Hãy tìm kiếm và trích xuất toàn bộ dữ liệu thực tế (tên gọi, cấu trúc menu, các màn hình/section chính, danh sách sản phẩm/tính năng/nội dung nổi bật, bảng màu, font chữ và các thông tin công khai) của dự án/ứng dụng sau để đóng gói dữ liệu clone trung thực: ${targetDesc}`,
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
    extractedData: {
      type: Type.OBJECT,
      properties: {
        sections: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              heading: { type: Type.STRING },
              summary: { type: Type.STRING },
            },
            required: ['heading', 'summary'],
          },
        },
        structuredItems: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              description: { type: Type.STRING },
              meta: { type: Type.STRING },
            },
            required: ['title', 'description'],
          },
        },
      },
      required: ['sections', 'structuredItems'],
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
    },
  },
  required: ['sourceMeta', 'extractedData', 'blueprint', 'files', 'previewHtml'],
};

function getStackInstruction(kind: 'web' | 'android', outputStack: OutputStack): string {
  if (kind === 'android') {
    if (outputStack === 'kotlin-xml') {
      return `Generate a clean Android Kotlin + XML Views project (6 to 7 files):
- settings.gradle.kts
- app/build.gradle.kts
- app/src/main/AndroidManifest.xml
- app/src/main/res/layout/activity_main.xml
- app/src/main/res/values/colors.xml
- app/src/main/java/com/clone/app/MainActivity.kt
- app/src/main/java/com/clone/app/ui/HomeFragment.kt
AND generate \`previewHtml\` as an interactive mobile Material 3 HTML5 prototype matching the cloned CH Play app's exact screens, bottom navigation tabs, interactive lists/cards, search/filter, and visual palette.`;
    }
    return `Generate a clean Android Kotlin + Jetpack Compose (Material 3) project (7 to 8 files):
- settings.gradle.kts
- app/build.gradle.kts
- app/src/main/AndroidManifest.xml
- app/src/main/java/com/clone/app/ui/theme/Color.kt
- app/src/main/java/com/clone/app/ui/theme/Theme.kt
- app/src/main/java/com/clone/app/MainActivity.kt
- app/src/main/java/com/clone/app/ui/screens/HomeScreen.kt
- app/src/main/java/com/clone/app/ui/screens/DetailScreen.kt
AND generate \`previewHtml\` as an interactive mobile Material 3 HTML5 prototype matching the cloned CH Play app's exact screens, bottom navigation tabs, interactive lists/cards, search/filter, and visual palette.`;
  }

  if (outputStack === 'html-tailwind') {
    return `Generate a complete multi-file static web clone (4 files):
- index.html (complete HTML5 with Tailwind CSS CDN + Google Fonts + interactive JS)
- styles/custom.css
- scripts/app.js
- README.md
AND set \`previewHtml\` to the full self-contained HTML5 document.`;
  }

  return `Generate a complete Vite + React + TypeScript + Tailwind CSS project (7 to 8 files):
- package.json
- index.html
- src/index.css
- src/App.tsx
- src/components/Navbar.tsx
- src/components/HeroSection.tsx
- src/components/MainWorkspace.tsx
- src/data/extractedData.ts (populated with the real target's extracted items/sections)
AND generate \`previewHtml\` as a complete, standalone HTML5 document with Tailwind CSS CDN (<script src="https://cdn.tailwindcss.com"></script>), Google Fonts, and clean vanilla JS interactivity mirroring the exact cloned interface.`;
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

export function slugifyModuleName(raw: string): string {
  const clean = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return clean || 'cloned-module';
}

export function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('GEMINI_API_KEY chưa được cấu hình')) {
    return {
      status: 500,
      message: raw,
    };
  }
  if (
    raw.includes('nội bộ') ||
    raw.includes('localhost') ||
    (raw.includes('không hợp lệ') && !raw.includes('API_KEY_INVALID')) ||
    raw.includes('giao thức') ||
    raw.includes('Link CH Play') ||
    raw.includes('thông tin đăng nhập') ||
    raw.includes('phân giải tên miền')
  ) {
    return {
      status: 400,
      message: raw,
    };
  }
  if (raw.includes('API_KEY_INVALID') || raw.includes('API key not valid')) {
    return {
      status: 403,
      message:
        'GEMINI_API_KEY không hợp lệ. Vui lòng kiểm tra lại khóa lấy từ aistudio.google.com/api-keys (không dư dấu ngoặc kép hoặc khoảng trắng).',
    };
  }
  if (raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return {
      status: 403,
      message: `API Key Gemini bị từ chối quyền (403). Nếu khóa đang đặt giới hạn HTTP Referrer/Website trên Google Cloud, hãy gỡ bỏ để dùng ở máy chủ backend. Chi tiết: ${raw.slice(0, 220)}`,
    };
  }
  if (raw.includes('NOT_FOUND') || raw.includes('404')) {
    return {
      status: 502,
      message: `Không tìm thấy model hoặc endpoint Gemini (404). Chi tiết: ${raw.slice(0, 220)}`,
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'Hệ thống đang vượt giới hạn lượt gọi API tạm thời. Vui lòng thử lại sau ít giây.',
    };
  }
  if (raw.includes('UNAVAILABLE') || raw.includes('503')) {
    return {
      status: 503,
      message: 'Mô hình AI đang quá tải tạm thời. Vui lòng thử lại sau vài giây.',
    };
  }
  return {
    status: 500,
    message: raw || 'Đã xảy ra lỗi khi phân tích và tạo mã nguồn clone.',
  };
}

export async function runClonePipeline(params: {
  target: string;
  mode?: TargetMode;
  outputStack?: OutputStack;
  customNotes?: string;
  apiKey?: string;
  extraHostValidator?: HostSafetyValidator;
}): Promise<CloneProject> {
  const {
    target,
    mode = 'auto',
    outputStack,
    customNotes = '',
    apiKey,
    extraHostValidator,
  } = params;

  const ai = createAiClient(apiKey);
  const parsed = parseUserTarget(target, mode);
  // Enforce URL safety upfront so internal/private/localhost targets fail fast
  await assertBasicSafeUrl(parsed.normalizedUrl, extraHostValidator);

  const resolvedStack: OutputStack =
    outputStack || (parsed.kind === 'android' ? 'kotlin-compose' : 'react-tailwind');

  let extractionMethod: 'live-scrape' | 'grounded-search' | 'hybrid' = 'live-scrape';
  let scrapedSummary = '';
  let iconUrl: string | undefined;
  let extractedColors: string[] = [];

  let baseExtractedData: ExtractedDataBundle = {
    rawTitle: '',
    rawDescription: '',
    language: 'vi',
    navItems: [],
    headings: [],
    ctas: [],
    sections: [],
    structuredItems: [],
    mediaUrls: [],
    jsonLdSummary: [],
    fonts: [],
    rawTextPreview: '',
  };

  if (parsed.kind === 'web') {
    let webInfo: ScrapedWebInfo | null = null;
    let techBundle: TechnicalBundleInspection | null = null;
    try {
      const fetched = await safeFetchHtml(parsed.normalizedUrl, extraHostValidator);
      webInfo = extractWebDetails(fetched.html, fetched.finalUrl, fetched.status);
      iconUrl = webInfo.iconUrl;
      extractedColors = webInfo.extractedColors;
      techBundle = await inspectWebTechnicalBundle(webInfo, fetched.finalUrl, extraHostValidator);
      if (techBundle.extraColors.length > 0) {
        extractedColors = Array.from(new Set([...extractedColors, ...techBundle.extraColors])).slice(0, 8);
      }
    } catch (fetchErr) {
      const msg = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
      if (msg.includes('nội bộ') || msg.includes('localhost') || msg.includes('giao thức')) {
        throw fetchErr;
      }
      console.warn('Direct web fetch warning:', msg);
    }

    const hasRichHtml = webInfo && webInfo.textExcerpt.length > 350 && webInfo.status < 400;
    let groundedInfo = '';
    if (!hasRichHtml) {
      extractionMethod = webInfo && webInfo.title ? 'hybrid' : 'grounded-search';
      groundedInfo = await fetchGroundedResearch(ai, parsed.normalizedUrl);
    }

    const mergedFonts = Array.from(
      new Set([...(webInfo?.fonts || []), ...(techBundle?.extraFonts || [])])
    ).slice(0, 8);

    baseExtractedData = {
      rawTitle: webInfo?.title || parsed.normalizedUrl,
      rawDescription: webInfo?.description || '',
      language: webInfo?.language || 'auto',
      navItems: webInfo?.navItems || [],
      headings: webInfo?.headings || [],
      ctas: webInfo?.buttons || [],
      sections: webInfo?.sections || [],
      structuredItems: [],
      mediaUrls: webInfo?.mediaUrls || [],
      jsonLdSummary: webInfo?.jsonLdSummary || [],
      fonts: mergedFonts,
      rawTextPreview: webInfo?.textExcerpt || groundedInfo.slice(0, 3000),
      extractionEvidence: {
        frameworkHints: webInfo?.frameworkHints || [],
        stylesheetsInspected: techBundle?.stylesheetsInspected || 0,
        scriptsDetected: webInfo?.scriptUrls.length || 0,
        sourceMapFilesFound: techBundle?.sourceMapFilesFound || 0,
        recoveredSourcePaths: techBundle?.recoveredSourcePaths || [],
        discoveredRoutes: webInfo?.discoveredRoutes || [],
        hasImportMap: Boolean(webInfo?.importMapText),
        hasHydrationData: Boolean(webInfo?.hydrationSummary),
        cssVariables: techBundle?.cssVariables || {},
        limitations: techBundle?.limitations || [],
      },
    };

    scrapedSummary = `TARGET TYPE: WEB PROJECT
URL: ${webInfo?.finalUrl || parsed.normalizedUrl}
TITLE: ${webInfo?.title || parsed.normalizedUrl}
DESCRIPTION: ${webInfo?.description || 'N/A'}
FRAMEWORKS & RUNTIME DETECTED: ${webInfo?.frameworkHints.join(', ') || 'Unknown'}
DISCOVERED ROUTES: ${webInfo?.discoveredRoutes.join(' | ') || 'N/A'}
RECOVERED SOURCE-MAP MODULES: ${techBundle?.recoveredSourcePaths.join(', ') || 'None public'}
NAV ITEMS: ${webInfo?.navItems.map((n) => n.label).join(' | ') || 'N/A'}
HEADINGS: ${webInfo?.headings.join(' | ') || 'N/A'}
BUTTONS / CTAs: ${webInfo?.buttons.join(' | ') || 'N/A'}
DETECTED HEX COLORS: ${extractedColors.join(', ') || 'N/A'}
DETECTED CSS VARIABLES: ${JSON.stringify(techBundle?.cssVariables || {})}
DETECTED FONTS: ${mergedFonts.join(', ') || 'N/A'}
HYDRATION / MANIFEST DATA: ${webInfo?.hydrationSummary || techBundle?.manifestSummary || 'N/A'}
EXTRACTED SECTIONS: ${JSON.stringify(webInfo?.sections || [])}
PAGE TEXT EXCERPT:
${webInfo?.textExcerpt || 'N/A'}

ADDITIONAL GROUNDED CONTEXT:
${groundedInfo || 'None needed'}`;
  } else {
    const pkgId = parsed.packageId!;
    let playInfo: ScrapedPlayAppInfo | null = null;
    try {
      const fetched = await safeFetchHtml(parsed.normalizedUrl, extraHostValidator);
      playInfo = extractPlayStoreDetails(fetched.html, pkgId, parsed.normalizedUrl);
      iconUrl = playInfo.iconUrl;
    } catch (fetchErr) {
      console.warn('Play Store fetch warning:', fetchErr instanceof Error ? fetchErr.message : fetchErr);
    }

    const hasRichPlayData = playInfo && playInfo.description.length > 180 && playInfo.title !== pkgId;
    let groundedInfo = '';
    if (!hasRichPlayData) {
      extractionMethod = playInfo && playInfo.title !== pkgId ? 'hybrid' : 'grounded-search';
      groundedInfo = await fetchGroundedResearch(
        ai,
        `Google Play Store Android App "${pkgId}" (${parsed.normalizedUrl})`
      );
    }

    baseExtractedData = {
      rawTitle: playInfo?.title || pkgId,
      rawDescription: playInfo?.description || '',
      language: 'vi',
      navItems: [],
      headings: [],
      ctas: ['Cài đặt', 'Mở ứng dụng', 'Chia sẻ'],
      sections: [],
      structuredItems: [],
      mediaUrls: playInfo?.screenshots || [],
      jsonLdSummary: [],
      fonts: ['Plus Jakarta Sans', 'Roboto'],
      rawTextPreview: playInfo?.rawTextExcerpt || groundedInfo.slice(0, 3000),
    };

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
Analyze the target source data below and build a faithful, high-craft, working clone project along with a complete structured dataset (\`extractedData\`) suitable for packaging into an AI Studio integration bundle.

${scrapedSummary}

USER CUSTOM NOTES / EMPHASIS:
${customNotes ? customNotes : 'Clone faithfully with clean UI, authentic content, working interactive controls, and crisp responsive layout.'}

OUTPUT STACK SPECIFICATION:
${getStackInstruction(parsed.kind, resolvedStack)}

CRITICAL QUALITY RULES:
1. \`previewHtml\` MUST be a complete, valid, self-contained HTML5 document (\`<!DOCTYPE html>...\`) with \`<script src="https://cdn.tailwindcss.com"></script>\`, Google Fonts, inline SVG icons, and real working JavaScript interactivity (tab switching, search/filtering, modals, state updates).
2. In \`extractedData\`, provide 4-8 clean \`sections\` and 4-10 \`structuredItems\` (representing real features, products, screens, pricing tiers, or content items from the target) so the exported \`extracted-data.json\` is complete and immediately usable.
3. NEVER use broken external placeholder URLs like \`images.unsplash.com\`, \`picsum.photos\`, or \`via.placeholder.com\` inside \`previewHtml\` or generated code. Use crisp inline SVG illustrations, CSS gradients, geometric UI cards, or clean typography.
4. Keep all blueprint descriptions, \`architectureSummary\`, \`featuresImplemented\`, and \`setupSteps\` in natural Vietnamese.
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

  const mergedColors: string[] =
    parsedJson.sourceMeta?.extractedColors?.length > 0
      ? parsedJson.sourceMeta.extractedColors
      : extractedColors;

  const finalTitle: string =
    parsedJson.sourceMeta?.title || parsed.packageId || parsed.normalizedUrl;

  const now = new Date().toISOString();
  const mergedSections =
    parsedJson.extractedData?.sections?.length > 0
      ? parsedJson.extractedData.sections
      : baseExtractedData.sections;
  const mergedItems =
    parsedJson.extractedData?.structuredItems?.length > 0
      ? parsedJson.extractedData.structuredItems
      : baseExtractedData.structuredItems;

  return {
    id: `clone_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    createdAt: now,
    updatedAt: now,
    inputTarget: target.trim(),
    outputStack: resolvedStack,
    integrationModuleSlug: slugifyModuleName(parsed.packageId || finalTitle),
    sourceMeta: {
      detectedKind: parsed.kind,
      title: finalTitle,
      subtitle: parsedJson.sourceMeta?.subtitle || '',
      sourceUrl: parsed.normalizedUrl,
      packageId: parsed.packageId,
      developerOrDomain:
        parsedJson.sourceMeta?.developerOrDomain ||
        (parsed.kind === 'android' ? parsed.packageId! : new URL(parsed.normalizedUrl).hostname),
      categoryOrType:
        parsedJson.sourceMeta?.categoryOrType ||
        (parsed.kind === 'android' ? 'Android App' : 'Web App'),
      iconUrl,
      rating: parsedJson.sourceMeta?.rating || '',
      downloads: parsedJson.sourceMeta?.downloads || '',
      extractedColors: mergedColors,
      extractionMethod,
    },
    extractedData: {
      ...baseExtractedData,
      rawTitle: finalTitle,
      sections: mergedSections,
      structuredItems: mergedItems,
      fonts:
        baseExtractedData.fonts.length > 0
          ? baseExtractedData.fonts
          : parsedJson.blueprint?.designTokens?.fonts || [],
    },
    blueprint: parsedJson.blueprint,
    files: parsedJson.files || [],
    previewHtml:
      parsedJson.previewHtml ||
      '<!DOCTYPE html><html><body><p>Không có dữ liệu xem trước.</p></body></html>',
  };
}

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

export async function runRefinePipeline(params: {
  project: CloneProject;
  instruction: string;
  apiKey?: string;
}): Promise<CloneProject> {
  const { project, instruction, apiKey } = params;
  const ai = createAiClient(apiKey);

  const filesDigest = (project.files || [])
    .map((f) => `--- ${f.path} ---\n${f.content.slice(0, 3500)}`)
    .join('\n\n');

  const prompt = `You are updating an existing cloned ${project.sourceMeta?.detectedKind === 'android' ? 'Android' : 'Web'} project (${project.sourceMeta?.title}) using stack "${project.outputStack}".

USER REFINEMENT INSTRUCTION:
${instruction.trim()}

CURRENT PROJECT FILES:
${filesDigest}

CURRENT PREVIEW HTML:
${(project.previewHtml || '').slice(0, 14000)}

TASK:
Apply the user's requested changes cleanly across BOTH the source code \`files\` array AND the \`previewHtml\` document so the live preview and downloadable codebase stay completely synchronized. Preserve existing working functionality and never use broken external image placeholders.`;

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

  return {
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
}
