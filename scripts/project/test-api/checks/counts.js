import { get, assertJsonApiCollection } from "../http.js";
import { RESOURCES } from "../manifest.js";

function formatDifference(path, before, after) {
  if (before === undefined) return `${path}: new in current report (${after})`;
  if (after === undefined) return `${path}: missing from current report (was ${before})`;
  const delta = after - before;
  return `${path}: ${before} -> ${after} (${delta >= 0 ? "+" : ""}${delta})`;
}

export function registerCountTests(runner, options = {}) {
  runner.test("resource counts", async (t) => {
    for (const resource of RESOURCES) {
      const document = assertJsonApiCollection(
        await get(`/${resource.path}`, { params: { "page[size]": 1 } }),
        resource.type,
        resource.path
      );
      t.recordCount(resource.path, document.meta.count);
    }

    const baseline = options.baselineCounts;
    if (!baseline) return;

    const paths = [...new Set([...Object.keys(baseline), ...Object.keys(runner.counts)])].sort();
    const differences = [];
    for (const path of paths) {
      const before = baseline[path];
      const after = runner.counts[path];
      if (before === after) continue;
      differences.push(formatDifference(path, before, after));
    }

    if (differences.length === 0) {
      const total = Object.values(runner.counts).reduce((sum, count) => sum + count, 0);
      console.log(`Counts unchanged: ${paths.length} resources, ${total} total.`);
      return;
    }

    const detail = differences.join("\n");
    if (options.allowCountChanges) {
      t.warn("Resource counts changed (allowed by --allow-count-changes).", detail);
      return;
    }
    throw new Error(`Resource counts changed compared with ${options.baselinePath}:\n${detail}`);
  });
}
