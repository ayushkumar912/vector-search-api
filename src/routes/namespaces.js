const { Router } = require("express");
const {
  listNamespaces,
  getNamespaceStats,
} = require("../services/vectorStore");

const router = Router();

router.get("/", async (req, res, next) => {
  const namespaces = await listNamespaces();
  res.json({ namespaces });
});

router.get("/:ns/stats", async (req, res, next) => {
  const { ns } = req.params;

  if (!ns || ns.length > 255) {
    const err = new Error(
      "namespace must be a non-empty string under 255 characters",
    );
    err.code = "VALIDATION_ERROR";
    return next(err);
  }

  const stats = await getNamespaceStats(ns);

  if (!stats) {
    const err = new Error(`Namespace "${ns}" not found`);
    err.code = "NOT_FOUND";
    return next(err);
  }

  res.json(stats);
});

module.exports = router;
