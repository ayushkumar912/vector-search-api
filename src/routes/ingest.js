const { Router } = require("express");
const { parse } = require("node-html-parser");
const { chunkText } = require("../services/chunker");
const { embed } = require("../services/embedder");
const { insertDocuments } = require("../services/vectorStore");

const router = Router();

const DEFAULT_CHUNK_SIZE = parseInt(process.env.CHUNK_SIZE || "400", 10);
const DEFAULT_CHUNK_OVERLAP = parseInt(process.env.CHUNK_OVERLAP || "80", 10);

async function ingestContent({
  content,
  namespace,
  metadata,
  chunkSize,
  chunkOverlap,
  source_url,
}) {
  const size = parseInt(chunkSize ?? DEFAULT_CHUNK_SIZE, 10);
  const overlap = parseInt(chunkOverlap ?? DEFAULT_CHUNK_OVERLAP, 10);

  const chunks = chunkText(content, size, overlap);
  if (chunks.length === 0) {
    const err = new Error("content produced no valid chunks after splitting");
    err.code = "VALIDATION_ERROR";
    throw err;
  }

  const embeddings = await embed(chunks);

  const rows = chunks.map((chunk, i) => ({
    content: chunk,
    embedding: embeddings[i],
    namespace,
    metadata,
    source_url: source_url ?? null,
    chunk_index: i,
  }));

  const inserted = await insertDocuments(rows);
  return {
    inserted: inserted.length,
    namespace,
    ids: inserted.map((r) => r.id),
  };
}

// POST /ingest
router.post("/", async (req, res, next) => {
  const {
    content,
    namespace = "default",
    metadata = {},
    chunkSize,
    chunkOverlap,
  } = req.body;

  if (!content || typeof content !== "string" || content.trim().length === 0) {
    const err = new Error("content is required and must be a non-empty string");
    err.code = "VALIDATION_ERROR";
    return next(err);
  }

  if (content.length > 5_000_000) {
    const err = new Error("content exceeds maximum allowed length of 5MB");
    err.code = "VALIDATION_ERROR";
    return next(err);
  }

  const size = parseInt(chunkSize ?? DEFAULT_CHUNK_SIZE, 10);
  const overlap = parseInt(chunkOverlap ?? DEFAULT_CHUNK_OVERLAP, 10);

  if (isNaN(size) || size < 50 || size > 10000) {
    const err = new Error("chunkSize must be an integer between 50 and 10000");
    err.code = "VALIDATION_ERROR";
    return next(err);
  }

  if (isNaN(overlap) || overlap < 0 || overlap >= size) {
    const err = new Error("chunkOverlap must be >= 0 and < chunkSize");
    err.code = "VALIDATION_ERROR";
    return next(err);
  }

  const result = await ingestContent({
    content,
    namespace,
    metadata,
    chunkSize: size,
    chunkOverlap: overlap,
  });
  res.json(result);
});

// POST /ingest/url
router.post("/url", async (req, res, next) => {
  const {
    url,
    namespace = "default",
    metadata = {},
    chunkSize,
    chunkOverlap,
  } = req.body;

  if (!url || typeof url !== "string") {
    const err = new Error("url is required and must be a string");
    err.code = "VALIDATION_ERROR";
    return next(err);
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(url);
  } catch {
    const err = new Error("url is not a valid URL");
    err.code = "VALIDATION_ERROR";
    return next(err);
  }

  if (!["http:", "https:"].includes(parsedUrl.protocol)) {
    const err = new Error("url must use http or https protocol");
    err.code = "VALIDATION_ERROR";
    return next(err);
  }

  let html;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    const response = await fetch(url, { signal: controller.signal });
    clearTimeout(timeout);

    if (!response.ok) {
      const err = new Error(`Failed to fetch URL: HTTP ${response.status}`);
      err.code = "VALIDATION_ERROR";
      return next(err);
    }

    html = await response.text();
  } catch (fetchErr) {
    if (fetchErr.name === "AbortError") {
      const err = new Error("URL fetch timed out after 10 seconds");
      err.code = "VALIDATION_ERROR";
      return next(err);
    }
    const err = new Error(`Failed to fetch URL: ${fetchErr.message}`);
    err.code = "VALIDATION_ERROR";
    return next(err);
  }

  const root = parse(html);
  root.querySelectorAll("script, style, noscript").forEach((el) => el.remove());
  const content = root.text.replace(/\s+/g, " ").trim();

  if (!content || content.length < 20) {
    const err = new Error("URL did not yield extractable text content");
    err.code = "VALIDATION_ERROR";
    return next(err);
  }

  const size = parseInt(chunkSize ?? DEFAULT_CHUNK_SIZE, 10);
  const overlap = parseInt(chunkOverlap ?? DEFAULT_CHUNK_OVERLAP, 10);

  const result = await ingestContent({
    content,
    namespace,
    metadata,
    chunkSize: size,
    chunkOverlap: overlap,
    source_url: url,
  });

  res.json(result);
});

module.exports = router;
