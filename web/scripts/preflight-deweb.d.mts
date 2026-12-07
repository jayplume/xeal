// Types for preflight-deweb.mjs (plain JavaScript so it runs anywhere Node runs, typed for deweb.ts).

export interface SiteFile {
  /** Path inside the site, with / separators: the path the gateway serves it at. */
  path: string;
  bytes: Buffer;
  size: number;
  /** Content type stored on chain with the file. */
  type: string;
  /** 0x-prefixed SHA-256 of the bytes: the fingerprint the gateway checks. */
  sha256: `0x${string}`;
  chunks: number;
}

export const CHUNK: number;
export const MAX_FILE: number;
export const TYPES: Record<string, string>;
export function scanHtml(text: string): string[];
export function scanCss(text: string): string[];
export function pathProblem(path: string): string | null;
export function scanDir(dir: string): { files: SiteFile[]; problems: string[] };
