const { Router } = require("express");
const { embed } = require("../services/embedder");
const { searchDocuments } = require("../services/vectorStore");
const { cacheAside } = require("../services/cache");
const { sha256 } = require("../utils/hash");

const router = Router();

router.get("/", async (req, res, next) => {
  const {
    q,
    namespace = "default",
    topK = "5",
    filters,
    minScore = "0",
  } = req.query;

  if (!q || typeof q !== "string" || q.trim().length === 0) {
    const err = new Error(
      "q (query) is required and must be a non-empty string",
    );
    err.code = "VALIDATION_ERROR";
    return next(err);
  }

  if (q.length > 10000) {
    const err = new Error("q exceeds maximum length of 10000 characters");
    err.code = "VALIDATION_ERROR";
    return next(err);
  }

  const topKInt = parseInt(topK, 10);
  if (isNaN(topKInt) || topKInt < 1 || topKInt > 20) {
    const err = new Error("topK must be an integer between 1 and 20");
    err.code = "VALIDATION_ERROR";
    return next(err);
  }

  const minScoreFloat = parseFloat(minScore);
  if (isNaN(minScoreFloat) || minScoreFloat < 0 || minScoreFloat > 1) {
    const err = new Error("minScore must be a float between 0 and 1");
    err.code = "VALIDATION_ERROR";
    return next(err);
  }

  let parsedFilters = null;
  if (filters) {
    try {
      parsedFilters =
        typeof filters === "string" ? JSON.parse(filters) : filters;
      if (typeof parsedFilters !== "object" || Array.isArray(parsedFilters)) {
        throw new Error();
      }
    } catch {
      const err = new Error("filters must be a valid JSON object");
      err.code = "VALIDATION_ERROR";
      return next(err);
    }
  }

  const cacheKey = `search:${sha256(
    q + namespace + topKInt + JSON.stringify(parsedFilters) + minScoreFloat,
  )}`;

  const { data: results, cached } = await cacheAside(
    cacheKey,
    async () => {
      const embedding = await embed(q);
      return searchDocuments({
        embedding,
        namespace,
        topK: topKInt,
        filters: parsedFilters,
        minScore: minScoreFloat,
      });
    },
    86400,
  );

  res.json({
    results: results.map((row) => ({
      id: row.id,
      content: row.content,
      score: parseFloat(row.score),
      metadata: row.metadata,
      namespace: row.namespace,
      sourceUrl: row.source_url,
      createdAt: row.created_at,
    })),
    cached,
    query: q,
  });
});

module.exports = router;
