import { readFile, writeFile } from "node:fs/promises";
import { API_BASE_URL } from "./config.js";
import { Runner } from "./runner.js";
import { registerContractTests } from "./checks/contract.js";
import { registerFrontendContractTests } from "./checks/frontend.js";
import { registerCountTests } from "./checks/counts.js";

function parseArgs(argv) {
  const options = { strict: false, verbose: false, filter: "", json: null, compare: null, allowCountChanges: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--strict") options.strict = true;
    else if (argument === "--verbose") options.verbose = true;
    else if (argument === "--filter") options.filter = argv[++index] || "";
    else if (argument === "--json") options.json = argv[++index] || null;
    else if (argument === "--compare") {
      const value = argv[++index];
      if (!value) throw new Error("--compare requires a report file");
      options.compare = value;
    } else if (argument === "--allow-count-changes") options.allowCountChanges = true;
    else if (argument === "--help" || argument === "-h") options.help = true;
    else throw new Error(`Unknown argument: ${argument}`);
  }
  return options;
}

async function loadBaselineCounts(path) {
  let report;
  try {
    report = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    console.error(`Cannot read baseline report ${path}: ${error.message}`);
    process.exit(2);
  }
  if (!report.counts || typeof report.counts !== "object" || Array.isArray(report.counts)) {
    console.error(`Baseline report ${path} has no counts. Run the baseline with this version of the test.`);
    process.exit(2);
  }
  return report.counts;
}

function printHelp() {
  console.log(`Usage: mu script project-scripts test-api [options]

Options:
  --strict          treat warnings as failures
  --verbose         print passing tests too
  --filter TEXT     only run tests whose name contains TEXT
  --json FILE       write the machine-readable report to FILE
  --compare FILE    compare resource counts with a previous report
  --allow-count-changes
                    report count changes as warnings instead of failures
  -h, --help        show this help

Environment:
  API_BASE_URL      default http://identifier
  HOST_HEADER       default localhost
  REQUEST_TIMEOUT_MS default 30000
`);
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    printHelp();
    process.exit(2);
  }

  if (options.help) {
    printHelp();
    return;
  }

  console.log(`API base: ${API_BASE_URL}`);
  console.log("");

  const baselineCounts = options.compare ? await loadBaselineCounts(options.compare) : null;

  const runner = new Runner(options);
  registerContractTests(runner);
  registerFrontendContractTests(runner);
  registerCountTests(runner, {
    baselineCounts,
    baselinePath: options.compare,
    allowCountChanges: options.allowCountChanges,
  });

  const summary = await runner.run();

  if (options.json) {
    await writeFile(options.json, JSON.stringify(summary, null, 2));
    console.log(`Report written to ${options.json}`);
  }

  process.exit(summary.failed > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(2);
});
