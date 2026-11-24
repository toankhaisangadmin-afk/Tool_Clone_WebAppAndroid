export type TargetMode = 'auto' | 'web' | 'android';

export type OutputStack =
  | 'react-tailwind'
  | 'html-tailwind'
  | 'kotlin-compose'
  | 'kotlin-xml';

export type IsolationStrategy = 'hybrid-safe' | 'iframe-strict' | 'scoped-native';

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

export interface ExtractionEvidenceMeta {
  frameworkHints: string[];
  stylesheetsInspected: number;
  scriptsDetected: number;
  sourceMapFilesFound: number;
  recoveredSourcePaths: string[];
  discoveredRoutes: string[];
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
