export const API_BASE_URL = (process.env.API_BASE_URL || "http://identifier").replace(/\/+$/, "");
export const HOST_HEADER = process.env.HOST_HEADER || "localhost";
export const REQUEST_TIMEOUT_MS = Number(process.env.REQUEST_TIMEOUT_MS || 30000);
export const PAGE_SIZE = 2;
