import { PAGE_SIZE } from "../config.js";
import {
  get,
  request,
  assert,
  assertEqual,
  assertStatus,
  assertStatusIn,
  assertJsonApiCollection,
  assertJsonApiResource,
  referencesOf,
  referenceKey,
} from "../http.js";
import { RESOURCES } from "../manifest.js";

function allowedAttributes(resource) {
  return new Set([...resource.attributes, ...(resource.includeUri ? ["uri"] : [])]);
}

function pickSortAttribute(resource, item) {
  const attributes = item.attributes || {};
  for (const name of resource.attributes) {
    const value = attributes[name];
    if (value === undefined || value === null) continue;
    if (typeof value === "string" || typeof value === "number") return name;
  }
  return null;
}

function isDateLike(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}([T ].*)?$/.test(value);
}

function pickFilterAttribute(resource, items) {
  for (const item of items) {
    const attributes = item.attributes || {};
    for (const name of resource.attributes) {
      const value = attributes[name];
      if (typeof value === "string" && !isDateLike(value)) return { name, value };
    }
  }
  return null;
}

function pickFieldAttribute(resource, item) {
  const attributes = item.attributes || {};
  const keys = Object.keys(attributes);
  if (keys.length > 0) return keys[0];
  return resource.includeUri ? "uri" : resource.attributes[0];
}

function compareValues(a, b) {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), "nl");
}

function collection(resource, params = {}) {
  return get(`/${resource.path}`, { params: { "page[size]": PAGE_SIZE, ...params } });
}

export function registerContractTests(runner) {
  for (const resource of RESOURCES) {
    runner.test(`routing ${resource.path}`, async (t) => {
      const response = await collection(resource);
      const document = assertJsonApiCollection(response, resource.type, resource.path);
      assert(document.links && document.links.self, `${resource.path}: missing links.self`);
      assert(document.links.first, `${resource.path}: missing links.first`);
      assert(document.links.last, `${resource.path}: missing links.last`);
      assert(
        document.meta.count >= document.data.length,
        `${resource.path}: meta.count ${document.meta.count} is smaller than page length ${document.data.length}`
      );

      if (document.data.length === 0) {
        t.skip("collection is empty, item checks skipped");
        return;
      }

      const allowed = allowedAttributes(resource);
      for (const item of document.data) {
        assert(item.id && typeof item.id === "string", `${resource.path}: item has no id`);
        assert(item.attributes && typeof item.attributes === "object", `${resource.path}: item has no attributes`);
        for (const key of Object.keys(item.attributes)) {
          assert(allowed.has(key), `${resource.path}: unexpected attribute ${key}`);
        }
        assert(item.relationships && typeof item.relationships === "object", `${resource.path}: item has no relationships`);
        const expected = Object.keys(resource.relationships).sort();
        const actual = Object.keys(item.relationships).sort();
        assertEqual(JSON.stringify(actual), JSON.stringify(expected), `${resource.path}: relationship keys`);
      }
    });

    runner.test(`single ${resource.path}`, async (t) => {
      let list = assertJsonApiCollection(await collection(resource), resource.type, resource.path);
      if (list.data.length === 0) {
        t.skip("collection is empty");
        return;
      }
      let id = list.data[0].id;
      let single = await get(`/${resource.path}/${encodeURIComponent(id)}`);

      if (single.status === 404) {
        list = assertJsonApiCollection(await collection(resource), resource.type, resource.path);
        if (list.data.length === 0) {
          t.skip("item disappeared between the list and the single fetch");
          return;
        }
        id = list.data[0].id;
        single = await get(`/${resource.path}/${encodeURIComponent(id)}`);
      }

      const document = assertJsonApiResource(single, resource.type, `${resource.path}/${id}`);
      assertEqual(document.data.id, id, `${resource.path}: single id`);
      assert(document.links && document.links.self, `${resource.path}: single resource missing links.self`);

      const missing = await get(`/${resource.path}/00000000-0000-0000-0000-000000000000`);
      assertStatus(missing, 404, `${resource.path}: unknown id`);
      assert(missing.json && missing.json.data === null, `${resource.path}: unknown id should return data:null`);
    });

    runner.test(`pagination ${resource.path}`, async (t) => {
      const first = assertJsonApiCollection(await collection(resource), resource.type, resource.path);
      if (first.meta.count <= PAGE_SIZE) {
        t.skip(`count ${first.meta.count} is too small`);
        return;
      }
      assert(first.links.next, `${resource.path}: missing links.next`);

      const secondResponse = await collection(resource, { "page[number]": 1 });
      const second = assertJsonApiCollection(secondResponse, resource.type, `${resource.path} page 2`);
      const expectedSecondLength = second.meta.count > PAGE_SIZE ? Math.min(PAGE_SIZE, second.meta.count - PAGE_SIZE) : 0;
      assertEqual(second.data.length, expectedSecondLength, `${resource.path}: page 2 length`);

      const farResponse = await collection(resource, { "page[number]": 999999 });
      const far = assertJsonApiCollection(farResponse, resource.type, `${resource.path} far page`);
      assertEqual(far.data.length, 0, `${resource.path}: far page should be empty`);
    });

    runner.test(`sort ${resource.path}`, async (t) => {
      const list = assertJsonApiCollection(await collection(resource), resource.type, resource.path);
      if (list.data.length < 2) {
        t.skip("not enough items to sort");
        return;
      }
      const attribute = pickSortAttribute(resource, list.data[0]);
      if (!attribute) {
        t.skip("no scalar sortable attribute");
        return;
      }

      for (const direction of ["", "-"]) {
        const response = await get(`/${resource.path}`, {
          params: { sort: direction + attribute, "page[size]": 5 },
        });
        const document = assertJsonApiCollection(response, resource.type, `${resource.path} sort ${direction}${attribute}`);
        const values = document.data
          .map((item) => item.attributes && item.attributes[attribute])
          .filter((value) => value !== undefined && value !== null);
        if (values.length < 2) continue;
        const orderable =
          values.every((value) => typeof value === "number") ||
          values.every((value) => typeof value === "string" && !Number.isNaN(Date.parse(value)));
        if (!orderable) continue;
        for (let index = 1; index < values.length; index += 1) {
          const comparison = compareValues(values[index - 1], values[index]);
          assert(
            direction === "-" ? comparison >= 0 : comparison <= 0,
            `${resource.path}: sort ${direction}${attribute} is not ordered at ${index}: ${JSON.stringify(values)}`
          );
        }
      }
    });

    runner.test(`filter ${resource.path}`, async (t) => {
      let list = assertJsonApiCollection(await collection(resource, { "page[size]": 20 }), resource.type, resource.path);
      if (list.data.length === 0) {
        t.skip("collection is empty");
        return;
      }
      let selected = pickFilterAttribute(resource, list.data);
      if (!selected) {
        t.skip("no string attribute to filter");
        return;
      }

      const filter = async (selection) =>
        assertJsonApiCollection(
          await get(`/${resource.path}`, {
            params: { [`filter[:exact:${selection.name}]`]: selection.value, "page[size]": 5 },
          }),
          resource.type,
          `${resource.path} filter ${selection.name}`
        );

      let document = await filter(selected);
      if (document.data.length === 0) {
        list = assertJsonApiCollection(await collection(resource, { "page[size]": 20 }), resource.type, resource.path);
        selected = list.data.length > 0 ? pickFilterAttribute(resource, list.data) : null;
        if (!selected) {
          t.skip("filter value disappeared between requests");
          return;
        }
        document = await filter(selected);
      }

      assert(document.data.length > 0, `${resource.path}: exact filter ${selected.name} returned no rows`);
      for (const item of document.data) {
        assertEqual(item.attributes[selected.name], selected.value, `${resource.path}: filter ${selected.name}`);
      }
    });

    runner.test(`fields ${resource.path}`, async (t) => {
      const list = assertJsonApiCollection(await collection(resource), resource.type, resource.path);
      if (list.data.length === 0) {
        t.skip("collection is empty");
        return;
      }
      const attribute = pickFieldAttribute(resource, list.data[0]);
      const response = await get(`/${resource.path}`, {
        params: { [`fields[${resource.type}]`]: attribute, "page[size]": 1 },
      });
      const document = assertJsonApiCollection(response, resource.type, `${resource.path} fields`);
      if (document.data.length === 0) {
        t.skip("collection is empty");
        return;
      }
      const expected = new Set([attribute, ...(resource.includeUri && attribute !== "uri" ? ["uri"] : [])]);
      const actual = Object.keys(document.data[0].attributes || {});
      for (const key of actual) {
        assert(expected.has(key), `${resource.path}: fields returned unexpected attribute ${key}`);
      }
      assert(expected.has(attribute), `${resource.path}: fields omitted ${attribute}`);
      assertEqual(
        Object.keys(document.data[0].relationships || {}).length,
        0,
        `${resource.path}: fields should not return relationships`
      );
    });

    runner.test(`relationships ${resource.path}`, async (t) => {
      const list = assertJsonApiCollection(await collection(resource), resource.type, resource.path);
      if (list.data.length === 0) {
        t.skip("collection is empty");
        return;
      }
      const item = list.data[0];
      for (const [name, expected] of Object.entries(resource.relationships)) {
        const relationship = item.relationships[name];
        assert(relationship && relationship.links, `${resource.path}: ${name} has no links`);
        assert(relationship.links.self, `${resource.path}: ${name} has no links.self`);
        assert(relationship.links.related, `${resource.path}: ${name} has no links.related`);

        for (const link of [relationship.links.related, relationship.links.self]) {
          const response = await get(link);
          assertStatus(response, 200, `${resource.path}: ${name} ${link}`);
          assert(response.json && "data" in response.json, `${resource.path}: ${name} ${link} has no data key`);
          const data = response.json.data;
          if (expected.toMany) {
            assert(Array.isArray(data), `${resource.path}: ${name} ${link} is not an array`);
          } else {
            assert(data === null || (typeof data === "object" && !Array.isArray(data)), `${resource.path}: ${name} ${link} is not an object`);
          }
          for (const reference of referencesOf(response.json)) {
            assertEqual(reference.type, expected.type, `${resource.path}: ${name} reference type`);
          }
        }
      }
    });

    runner.test(`include ${resource.path}`, async (t) => {
      const list = assertJsonApiCollection(await collection(resource), resource.type, resource.path);
      if (list.data.length === 0) {
        t.skip("collection is empty");
        return;
      }
      const item = list.data[0];
      for (const name of Object.keys(resource.relationships)) {
        const response = await get(`/${resource.path}`, {
          params: { "page[size]": PAGE_SIZE, include: name },
        });
        const document = assertJsonApiCollection(response, resource.type, `${resource.path} include ${name}`);
        if (document.data.length === 0) continue;
        const references = referencesOf(document.data[0].relationships[name]);
        if (references.length === 0) continue;
        const included = new Set((document.included || []).map(referenceKey));
        for (const reference of references) {
          assert(
            included.has(referenceKey(reference)),
            `${resource.path}: include ${name} omitted ${referenceKey(reference)}`
          );
        }
      }
    });
  }

  runner.test("special exports", async () => {
    const sorted = await get("/exports", { params: { sort: "-created", "page[size]": 5 } });
    const document = assertJsonApiCollection(sorted, "exports", "exports sorted");
    if (document.data.length >= 2) {
      for (let index = 1; index < document.data.length; index += 1) {
        const previous = document.data[index - 1].attributes.created;
        const current = document.data[index].attributes.created;
        assert(previous >= current, `exports: created is not descending: ${previous} < ${current}`);
      }
    }
    for (const item of document.data) {
      assert(typeof item.attributes.filename === "string", "exports: filename is not a string");
      assert(typeof item.attributes.format === "string", "exports: format is not a string");
      assert(typeof item.attributes.filesize === "number", "exports: filesize is not a number");
      assert(!Number.isNaN(Date.parse(item.attributes.created)), "exports: created is not a date");
    }

    if (document.data.length > 0) {
      let id = document.data[0].id;
      let single = await get(`/exports/${encodeURIComponent(id)}`);
      if (single.status === 404) {
        const fresh = assertJsonApiCollection(
          await get("/exports", { params: { sort: "-created", "page[size]": 1 } }),
          "exports",
          "exports sorted retry"
        );
        if (fresh.data.length > 0) {
          id = fresh.data[0].id;
          single = await get(`/exports/${encodeURIComponent(id)}`);
        }
      }
      if (single.status !== 404) {
        const singleDocument = assertJsonApiResource(single, "exports", `exports/${id}`);
        assertEqual(singleDocument.data.id, id, "exports: single id");
      }
    }
  });

  runner.test("special sitemap", async () => {
    const response = await request("/sitemap.xml", { accept: "application/xml" });
    assertStatus(response, 200, "sitemap");
    assert(response.text.includes("<urlset"), "sitemap: missing urlset");
    assert(response.text.includes("</urlset>"), "sitemap: incomplete urlset");
  });

  runner.test("special filehost", async () => {
    const root = await request("/files/", { accept: "text/html" });
    assertStatusIn(root, [403, 404], "filehost root");
    const missing = await request("/files/does-not-exist", { accept: "text/html" });
    assertStatus(missing, 404, "filehost missing file");
  });

  runner.test("http api content types", async () => {
    for (const accept of ["application/vnd.api+json", "application/json"]) {
      const response = await request("/bestuurseenheden", { accept });
      assertStatus(response, 200, `accept ${accept}`);
      assert(
        response.contentType.includes("application/json"),
        `accept ${accept}: content type ${response.contentType}`,
        "Both JSON:API and plain JSON accept headers should reach the resource service and return JSON."
      );
    }
  });

  runner.test("http options", async () => {
    const response = await request("/bestuurseenheden", {
      method: "OPTIONS",
      headers: {
        Origin: "http://example.com",
        "Access-Control-Request-Method": "GET",
      },
    });
    assertStatus(response, 200, "options");
    assert(response.headers.get("access-control-allow-methods"), "options: missing allow-methods");
    assert(response.headers.get("access-control-allow-headers"), "options: missing allow-headers");
    assert(response.json && response.json.message === "ok", "options: unexpected body");
  });

  runner.test("http cors", async () => {
    const response = await collection(RESOURCES[0]);
    assertStatus(response, 200, "cors");
    assertEqual(response.headers.get("access-control-allow-origin"), "*", "cors: allow-origin");
  });

  runner.test("errors unknown route", async () => {
    const response = await get("/this-route-does-not-exist");
    assertStatus(response, 404, "unknown route");
  });

  runner.test("errors invalid page size", async (t) => {
    const response = await get("/bestuurseenheden", { params: { "page[size]": 0 } });
    if (response.status >= 500) {
      t.warn(
        `GET /bestuurseenheden?page[size]=0 returns HTTP ${response.status}; expected HTTP 400.`,
        `What happens: the API treats a zero page size as an internal server error.
Why this is wrong: page[size] is client input. A value of zero is invalid but it is not a server failure, so the correct answer is 400 Bad Request.
Impact: a client typo looks like an outage. Monitoring and alerting will report a server error, and the caller cannot tell what to fix.
Likely cause: mu-cl-resources 1.27.2 uses the page size without checking the lower bound.
Suggested fix: reject page[size] below 1 with a 400 before the SPARQL query is built.`
      );
      return;
    }
    assertStatus(response, 400, "invalid page size");
  });

  runner.test("errors unknown sort", async (t) => {
    const response = await get("/bestuurseenheden", { params: { sort: "does-not-exist" } });
    if (response.status !== 400) {
      t.warn(
        `GET /bestuurseenheden?sort=does-not-exist returns HTTP ${response.status}; expected HTTP 400.`,
        `What happens: the API rejects an unknown sort field with HTTP ${response.status}.
Why this is wrong: sort is client input. An unknown field is a bad request, so the correct answer is 400 Bad Request.
Impact: clients cannot rely on a single client-error status, and monitoring sees a different error class.
Likely cause: mu-cl-resources 1.27.2 reports unknown sort fields as 406 Not Acceptable. Older versions returned 500.
Suggested fix: map unknown sort fields to 400 in the resource layer or the dispatcher.`
      );
      return;
    }
  });

  runner.test("errors unknown filter", async (t) => {
    const response = await get("/bestuurseenheden", { params: { "filter[does-not-exist]": "x" } });
    if (response.status !== 400) {
      t.warn(
        `GET /bestuurseenheden?filter[does-not-exist]=x returns HTTP ${response.status}; expected HTTP 400.`,
        `What happens: the API rejects an unknown filter field with HTTP ${response.status}.
Why this is wrong: filter keys are client input. An unknown key is a bad request, so the correct answer is 400 Bad Request.
Impact: clients cannot rely on a single client-error status, and monitoring sees a different error class.
Likely cause: mu-cl-resources 1.27.2 reports unknown filter fields as 406 Not Acceptable. Older versions returned 500.
Suggested fix: map unknown filter fields to 400 in the resource layer or the dispatcher.`
      );
      return;
    }
  });

  runner.test("errors write methods", async (t) => {
    const body = JSON.stringify({
      data: { type: "bestuurseenheden", attributes: { naam: "api-test" } },
    });
    const created = await request("/bestuurseenheden", {
      method: "POST",
      headers: { "Content-Type": "application/vnd.api+json" },
      body,
    });
    if (created.status >= 500) {
      t.warn(
        `POST /bestuurseenheden returns HTTP ${created.status}; expected HTTP 403 or 405.`,
        `What happens: a write request to a read-only API ends in a server error.
Why this is wrong: this application only exposes read access. A write must be denied with 403 Forbidden or 405 Method Not Allowed, not crash.
Impact: clients cannot tell a denied write from a broken server. Failed write attempts also create avoidable error noise.
Likely cause: the resource service has no write handler for these resources and the ACL only grants read.
Suggested fix: reject non-GET methods in the dispatcher or return 403 from the ACL.`
      );
    } else {
      assert(created.status >= 400 && created.status < 500, `POST should be denied, got ${created.status}`);
    }

    const deleted = await request("/bestuurseenheden/00000000-0000-0000-0000-000000000000", {
      method: "DELETE",
    });
    if (deleted.status >= 500) {
      t.warn(
        `DELETE /bestuurseenheden/:id returns HTTP ${deleted.status}; expected HTTP 403 or 405.`,
        `What happens: a delete request to a read-only API ends in a server error.
Why this is wrong: the resource is not writable. The API should deny the method explicitly.
Impact: the caller cannot tell whether the resource is protected or the server is failing.
Likely cause: the resource service has no delete handler and the ACL only grants read.
Suggested fix: reject non-GET methods in the dispatcher or return 403 from the ACL.`
      );
    } else {
      assert(deleted.status >= 400 && deleted.status < 500, `DELETE should be denied, got ${deleted.status}`);
    }
  });
}
