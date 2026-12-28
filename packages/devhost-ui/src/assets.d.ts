declare module "*.css" {}

declare module "*.woff2" {
  const src: string;
  export default src;
}

declare module "istanbul-lib-coverage" {
  export type CoverageMapData = Record<string, unknown>;
  export interface ICoverageMetric {
    pct: number | "Unknown";
  }
  export interface ICoverageMap {
    files(): string[];
    merge(data: CoverageMapData): void;
    toJSON(): CoverageMapData;
    getCoverageSummary(): {
      data: Record<"statements" | "branches" | "functions" | "lines", ICoverageMetric>;
    };
  }
  export function createCoverageMap(data?: CoverageMapData): ICoverageMap;
}

declare module "istanbul-lib-instrument" {
  export interface IInstrumenter {
    instrumentSync(code: string, filename: string): string;
    lastFileCoverage(): unknown;
  }
  export function createInstrumenter(options?: Record<string, unknown>): IInstrumenter;
}
