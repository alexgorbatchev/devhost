import path from "node:path";
import { parseArgs } from "node:util";

import { lcovParser, type LineEntry, type SectionSummary } from "@friedemannsommer/lcov-parser";

import { formatLineCoverageTable } from "./formatLineCoverageTable";
import { mergeLineCoverage } from "./mergeLineCoverage";
import { readLineCoverageTotals } from "./readLineCoverageTotals";
import type { IFileLineCoverage, ILineCoverageTotals } from "./types";

interface IIstanbulStatementRange {
  start: { line: number };
}

interface IIstanbulFileCoverage {
  path?: string;
  s?: Record<string, number>;
  statementMap?: Record<string, IIstanbulStatementRange>;
}

function parseIstanbulJsonReport(rawJson: string): SectionSummary[] {
  const parsed: Record<string, IIstanbulFileCoverage> = JSON.parse(rawJson);
  const cwd: string = process.cwd();
  const sections: SectionSummary[] = [];

  for (const [entryKey, fileCoverage] of Object.entries(parsed)) {
    const filePath: string = fileCoverage.path ?? entryKey;
    const relativePath: string = path.isAbsolute(filePath)
      ? path.relative(cwd, filePath).split(path.sep).join("/")
      : filePath;
    const lineHits = new Map<number, number>();
    const statementMap = fileCoverage.statementMap ?? {};
    const statementCounts = fileCoverage.s ?? {};

    for (const [statementId, range] of Object.entries(statementMap)) {
      const line: number = range.start.line;
      const count: number = statementCounts[statementId] ?? 0;
      const previous: number | undefined = lineHits.get(line);
      lineHits.set(line, previous === undefined ? count : Math.max(previous, count));
    }

    const details: LineEntry[] = [...lineHits]
      .sort(([left], [right]): number => left - right)
      .map(([line, hit]): LineEntry => ({ hit, line }));

    const hitCount: number = details.filter((entry): boolean => entry.hit > 0).length;
    if (hitCount === 0) {
      continue;
    }

    sections.push({
      branches: { details: [], hit: 0, instrumented: 0 },
      functions: { details: [], hit: 0, instrumented: 0 },
      lines: {
        details,
        hit: hitCount,
        instrumented: details.length,
      },
      mcdc: { details: [], hit: 0, instrumented: 0 },
      name: "",
      path: relativePath,
    });
  }

  return sections;
}

// Merges the LCOV or Istanbul JSON reports of the package's test runs into one line-coverage table and fails when
// the total is below the floor:
//
//   bun scripts/lineCoverage/reportCoverage.ts --minimum-line-coverage 80 <report>...

const { positionals: reportPaths, values } = parseArgs({
  allowPositionals: true,
  args: Bun.argv.slice(2),
  options: { "minimum-line-coverage": { type: "string" } },
});
const minimumLineCoverage: number = Number(values["minimum-line-coverage"]);

if (
  values["minimum-line-coverage"] === undefined ||
  Number.isNaN(minimumLineCoverage) ||
  minimumLineCoverage < 0 ||
  minimumLineCoverage > 100 ||
  reportPaths.length === 0
) {
  console.error("Usage: bun scripts/lineCoverage/reportCoverage.ts --minimum-line-coverage <0-100> <lcov.info>...");
  process.exit(2);
}

const reports: SectionSummary[][] = [];

for (const reportPath of reportPaths) {
  const reportFile = Bun.file(reportPath);

  // A missing report would otherwise count every file its run covers as untested, or as not existing at all.
  if (!(await reportFile.exists())) {
    console.error(`Coverage report ${reportPath} does not exist. Run that test suite with coverage first.`);
    process.exit(1);
  }

  const reportText: string = await reportFile.text();
  reports.push(
    reportPath.endsWith(".json") ? parseIstanbulJsonReport(reportText) : await lcovParser({ from: reportText }),
  );
}

const files: IFileLineCoverage[] = mergeLineCoverage(reports);
const totals: ILineCoverageTotals = readLineCoverageTotals(files);

console.log(formatLineCoverageTable(files, totals));

if (totals.percentage < minimumLineCoverage) {
  console.error(
    `\nLine coverage ${totals.percentage.toFixed(2)}% is below the floor of ${minimumLineCoverage.toFixed(2)}%.`,
  );
  process.exit(1);
}
