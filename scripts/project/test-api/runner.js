class SkipTest extends Error {}

export class Runner {
  constructor(options = {}) {
    this.strict = Boolean(options.strict);
    this.verbose = Boolean(options.verbose);
    this.filter = options.filter || "";
    this.tests = [];
    this.results = [];
    this.counts = {};
  }

  test(name, fn) {
    this.tests.push({ name, fn });
  }

  async run() {
    const started = Date.now();
    for (const test of this.tests) {
      if (this.filter && !test.name.includes(this.filter)) continue;
      const result = await this.execute(test);
      this.results.push(result);
      this.report(result);
    }
    const summary = this.summary(Date.now() - started);
    this.reportSummary(summary);
    return summary;
  }

  async execute(test) {
    const warnings = [];
    const context = {
      warn: (message, detail) => warnings.push({ message, detail }),
      skip: (message) => {
        throw new SkipTest(message);
      },
      recordCount: (path, count) => {
        this.counts[path] = count;
      },
    };
    const started = Date.now();
    try {
      await test.fn(context);
      return {
        name: test.name,
        status: warnings.length > 0 ? "warn" : "pass",
        warnings,
        durationMs: Date.now() - started,
      };
    } catch (error) {
      if (error instanceof SkipTest) {
        return {
          name: test.name,
          status: "skip",
          warnings,
          message: error.message,
          durationMs: Date.now() - started,
        };
      }
      return {
        name: test.name,
        status: "fail",
        warnings,
        message: error && error.message ? error.message : String(error),
        details: error && error.details ? error.details : null,
        stack: error && error.stack ? error.stack : null,
        durationMs: Date.now() - started,
      };
    }
  }

  report(result) {
    const duration = `${result.durationMs}ms`;
    if (result.status === "fail") {
      console.log(`FAIL  ${result.name} (${duration})`);
      console.log(indent(result.message));
      if (result.details) console.log(indent(result.details));
      if (this.verbose && result.stack) console.log(indent(result.stack));
    } else if (result.status === "warn") {
      console.log(`WARN  ${result.name} (${duration})`);
      for (const warning of result.warnings) {
        console.log(indent(warning.message));
        if (warning.detail) console.log(indent(warning.detail));
      }
    } else if (result.status === "skip") {
      if (this.verbose) console.log(`SKIP  ${result.name} (${duration}) ${result.message}`);
    } else if (this.verbose) {
      console.log(`PASS  ${result.name} (${duration})`);
    }
  }

  summary(durationMs) {
    const statusCounts = { pass: 0, warn: 0, fail: 0, skip: 0 };
    for (const result of this.results) statusCounts[result.status] += 1;
    const failed = statusCounts.fail + (this.strict ? statusCounts.warn : 0);
    return {
      ...statusCounts,
      durationMs,
      strict: this.strict,
      failed,
      counts: { ...this.counts },
      countsTotal: Object.values(this.counts).reduce((total, count) => total + count, 0),
      results: this.results,
    };
  }

  reportSummary(summary) {
    const paths = Object.keys(summary.counts).sort();
    if (paths.length > 0) {
      const width = Math.max(...paths.map((path) => path.length));
      console.log("");
      console.log(`Resource counts (${paths.length}, total ${summary.countsTotal}):`);
      for (const path of paths) {
        console.log(`  ${path.padEnd(width)}  ${summary.counts[path]}`);
      }
    }
    console.log("");
    console.log(
      `${summary.pass} passed, ${summary.fail} failed, ${summary.warn} warnings, ${summary.skip} skipped in ${summary.durationMs}ms`
    );
    if (this.strict && summary.warn > 0) {
      console.log("Strict mode: warnings count as failures.");
    }
  }
}

function indent(text) {
  return String(text)
    .split("\n")
    .map((line) => `      ${line}`)
    .join("\n");
}
