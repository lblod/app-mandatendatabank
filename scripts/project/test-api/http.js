import http from "node:http";
import https from "node:https";
import { API_BASE_URL, HOST_HEADER, REQUEST_TIMEOUT_MS } from "./config.js";

function buildUrl(path, params) {
  const url = path.startsWith("http") ? path : API_BASE_URL + path;
  if (!params || Object.keys(params).length === 0) return url;
  const search = [];
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    search.push(`${key}=${encodeURIComponent(String(value))}`);
  }
  return url + (url.includes("?") ? "&" : "?") + search.join("&");
}

export function request(path, options = {}) {
  const {
    params,
    accept = "application/vnd.api+json",
    headers = {},
    method = "GET",
    body,
    timeoutMs = REQUEST_TIMEOUT_MS,
  } = options;

  const url = buildUrl(path, params);
  const parsed = new URL(url);
  const client = parsed.protocol === "https:" ? https : http;

  return new Promise((resolve, reject) => {
    const requestHeaders = {
      Host: HOST_HEADER,
      Accept: accept,
      ...headers,
    };
    if (body !== undefined) {
      requestHeaders["Content-Length"] = Buffer.byteLength(body);
    }

    const outgoing = client.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port,
        path: parsed.pathname + parsed.search,
        method,
        headers: requestHeaders,
      },
      (incoming) => {
        const chunks = [];
        incoming.on("data", (chunk) => chunks.push(chunk));
        incoming.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          const responseHeaders = new Headers(incoming.headers);
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {
            json = null;
          }
          resolve({
            url,
            status: incoming.statusCode || 0,
            headers: responseHeaders,
            contentType: responseHeaders.get("content-type") || "",
            text,
            json,
          });
        });
      }
    );

    outgoing.setTimeout(timeoutMs, () => {
      outgoing.destroy(new Error(`Request timed out after ${timeoutMs}ms: ${url}`));
    });
    outgoing.on("error", reject);
    if (body !== undefined) outgoing.write(body);
    outgoing.end();
  });
}

export function get(path, options = {}) {
  return request(path, options);
}

function fail(message, details) {
  const error = new Error(message);
  if (details) error.details = details;
  throw error;
}

export function assert(condition, message, details) {
  if (!condition) fail(message, details);
}

export function assertEqual(actual, expected, message, details) {
  if (actual !== expected) {
    fail(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`, details);
  }
}

export function assertStatus(response, expected, label, details) {
  if (response.status !== expected) {
    fail(
      `${label}: expected HTTP ${expected}, got ${response.status} (${response.contentType}) ${response.text.slice(0, 300)}`,
      details
    );
  }
}

export function assertStatusIn(response, expected, label, details) {
  if (!expected.includes(response.status)) {
    fail(
      `${label}: expected HTTP ${expected.join(" or ")}, got ${response.status} (${response.contentType}) ${response.text.slice(0, 300)}`,
      details
    );
  }
}

export function assertJsonApiCollection(response, type, label) {
  assertStatus(
    response,
    200,
    label,
    "A JSON:API collection endpoint must return HTTP 200 with a JSON body. " +
      "If this fails, the route is not reachable or the resource service is not answering."
  );
  assert(
    response.contentType.includes("application/json"),
    `${label}: content type is ${response.contentType}`,
    "The resource service should return application/json for JSON:API responses. " +
      "A different content type usually means the request was routed to another service."
  );
  assert(response.json && typeof response.json === "object", `${label}: body is not JSON`);
  assert(
    Array.isArray(response.json.data),
    `${label}: data is not an array`,
    "A collection response must have a data array. An object or null means the endpoint is not a collection."
  );
  assert(
    response.json.meta && Number.isInteger(response.json.meta.count),
    `${label}: meta.count is not an integer`,
    "This stack enables include-count-in-paginated-responses, so every collection must report meta.count."
  );
  if (type) {
    for (const item of response.json.data) {
      assertEqual(item.type, type, `${label}: item type`, "The item type must match the resource type in the manifest.");
    }
  }
  return response.json;
}

export function assertJsonApiResource(response, type, label) {
  assertStatus(
    response,
    200,
    label,
    "A single JSON:API resource endpoint must return HTTP 200 with a JSON body. " +
      "A 404 here means the id is not exposed or the route is wrong."
  );
  assert(
    response.contentType.includes("application/json"),
    `${label}: content type is ${response.contentType}`,
    "The resource service should return application/json for JSON:API responses."
  );
  assert(response.json && typeof response.json === "object", `${label}: body is not JSON`);
  assert(
    response.json.data && typeof response.json.data === "object",
    `${label}: data is not an object`,
    "A single-resource response must have a data object. A null means the resource was not found."
  );
  if (type) {
    assertEqual(
      response.json.data.type,
      type,
      `${label}: resource type`,
      "The resource type must match the resource type in the manifest."
    );
  }
  return response.json;
}

export function referenceKey(reference) {
  return `${reference.type}:${reference.id}`;
}

export function referencesOf(relationship) {
  const data = relationship && relationship.data;
  if (data === undefined || data === null) return [];
  return Array.isArray(data) ? data : [data];
}
