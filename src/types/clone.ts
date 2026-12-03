export type TargetMode = 'auto' | 'web' | 'android';

export type OutputStack =
  | 'react-tailwind'
  | 'html-tailwind'
  | 'kotlin-compose'
  | 'kotlin-xml';

export type IsolationStrategy = 'hybrid-safe' | 'iframe-strict' | 'scoped-native';

export type PackageLayout = 'hybrid-module' | 'aistudio-root';

export interface CloneFile {
  path: string;
  language: string;
  content: string;
}

export interface DesignTokenColor {
  name: string;
  hex: string;
  usage: string;
}

export interface BlueprintModule {
  name: string;
  role: string;
  details: string;
}

export interface CloneBlueprint {
  architectureSummary: string;
  designTokens: {
    colors: DesignTokenColor[];
    fonts: string[];
    layoutPattern: string;
  };
  modules: BlueprintModule[];
  featuresImplemented: string[];
  setupSteps: string[];
}

export interface CloneSourceMeta {
  detectedKind: 'web' | 'android';
  title: string;
  subtitle: string;
  sourceUrl: string;
  packageId?: string;
  developerOrDomain: string;
  categoryOrType: string;
  iconUrl?: string;
  rating?: string;
  downloads?: string;
  extractedColors: string[];
  extractionMethod: 'live-scrape' | 'grounded-search' | 'hybrid';
}

export interface ExtractedDataItem {
  title: string;
  description: string;
  meta?: string;
  imageUrl?: string;
}

export interface ReaVendorFingerprint {
  name: string;
  kind: 'bundle_runtime' | 'vendor_fingerprint' | 'route_framework';
  confidence: 'high' | 'medium';
  detector: string;
}

export interface ReaDiscoveredEndpoint {
  value: string;
  mechanism: string;
  method?: string;
  sourceScript: string;
}

export interface ReaModuleEdge {
  from: string;
  specifier: string;
  kind: 'static_import' | 'dynamic_import' | 'worker_import' | 'require';
}

export interface ReaStorageKeyFact {
  storage: 'localStorage' | 'sessionStorage';
  key: string;
  operation: 'get' | 'set' | 'remove';
}

export interface ReaWebMcpDeclaration {
  name: string;
  kind: 'declarative' | 'imperative';
  trust: 'page-declared-untrusted';
}

export interface ReaSourceMapRecord {
  scriptUrl: string;
  mapUrl: string;
  status: 'included' | 'partial' | 'fetch_failed' | 'invalid';
  sourcesCount: number;
  recoveredFilesCount: number;
  sha256Prefix?: string;
  limitation?: string;
}

export interface ReaRecoveredSourceFile {
  path: string;
  content: string;
  bytes: number;
}

export interface ExtractionEvidenceMeta {
  analysisMode?: 'rea-static-bundle' | 'rea-android-metadata';
  frameworkHints: string[];
  stylesheetsInspected: number;
  scriptsDetected: number;
  scriptsInspected?: number;
  inlineScriptsAnalyzed?: number;
  sourceMapFilesFound: number;
  recoveredSourcePaths: string[];
  recoveredSources?: ReaRecoveredSourceFile[];
  sourceMapDetails?: ReaSourceMapRecord[];
  discoveredRoutes: string[];
  discoveredEndpoints?: ReaDiscoveredEndpoint[];
  moduleEdges?: ReaModuleEdge[];
  storageKeys?: ReaStorageKeyFact[];
  vendorFingerprints?: ReaVendorFingerprint[];
  webMcpDeclarations?: ReaWebMcpDeclaration[];
  hasImportMap: boolean;
  hasHydrationData: boolean;
  cssVariables: Record<string, string>;
  limitations: string[];
}

export interface ExtractedDataBundle {
  rawTitle: string;
  rawDescription: string;
  language: string;
  navItems: Array<{ label: string; href: string }>;
  headings: string[];
  ctas: string[];
  sections: Array<{ heading: string; summary: string }>;
  structuredItems: ExtractedDataItem[];
  mediaUrls: string[];
  jsonLdSummary: string[];
  fonts: string[];
  rawTextPreview: string;
  extractionEvidence?: ExtractionEvidenceMeta;
}

export interface CloneProject {
  id: string;
  createdAt: string;
  updatedAt: string;
  inputTarget: string;
  outputStack: OutputStack;
  integrationModuleSlug: string;
  defaultPackageLayout?: PackageLayout;
  sourceMeta: CloneSourceMeta;
  blueprint: CloneBlueprint;
  extractedData: ExtractedDataBundle;
  files: CloneFile[];
  previewHtml: string;
}

export interface CloneRequestPayload {
  target: string;
  mode: TargetMode;
  outputStack: OutputStack;
  customNotes?: string;
}

export interface RefineRequestPayload {
  project: CloneProject;
  instruction: string;
}
