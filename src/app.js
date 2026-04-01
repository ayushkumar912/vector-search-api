require("dotenv").config();
require("express-async-errors");

const express = require("express");
const pinoHttp = require("pino-http");
const logger = require("./utils/logger");
const auth = require("./middleware/auth");
const rateLimiter = require("./middleware/rateLimiter");
const errorHandler = require("./middleware/errorHandler");

const ingestRouter = require("./routes/ingest");
const searchRouter = require("./routes/search");
const documentsRouter = require("./routes/documents");
const namespacesRouter = require("./routes/namespaces");

const { pool } = require("./db/pool");
const { ping: redisPing } = require("./services/cache");

const app = express();

app.use(express.json({ limit: "10mb" }));

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          method: req.method,
          url: req.url,
          apiKey: req.headers["authorization"]
            ? req.headers["authorization"].slice(-4)
            : undefined,
        };
      },
      res(res) {
        return { statusCode: res.statusCode };
      },
    },
    customSuccessMessage(req, res, responseTime) {
      return `${req.method} ${req.url} ${res.statusCode} ${responseTime}ms`;
    },
    customAttributeKeys: {
      responseTime: "durationMs",
    },
  }),
);

app.use(auth);
app.use(rateLimiter);
app.get("/health", async (req, res) => {
  let postgresStatus = "connected";
  let redisStatus = "connected";

  try {
    await pool.query("SELECT 1");
  } catch {
    postgresStatus = "error";
  }

  try {
    await redisPing();
  } catch {
    redisStatus = "error";
  }

  res.json({
    status:
      postgresStatus === "connected" && redisStatus === "connected"
        ? "ok"
        : "degraded",
    postgres: postgresStatus,
    redis: redisStatus,
    uptime: Math.floor(process.uptime()),
  });
});

app.use("/ingest", ingestRouter);
app.use("/search", searchRouter);
app.use("/documents", documentsRouter);
app.use("/namespaces", namespacesRouter);

app.use((req, res) => {
  res.status(404).json({ error: "Route not found", code: "NOT_FOUND" });
});

app.use(errorHandler);

module.exports = app;
