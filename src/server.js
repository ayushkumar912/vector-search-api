require("dotenv").config();

const http = require("http");
const app = require("./app");
const { runMigrations } = require("./db/pool");
const { pool } = require("./db/pool");
const { redis } = require("./services/cache");
const logger = require("./utils/logger");

const PORT = parseInt(process.env.PORT || "3000", 10);

async function start() {
  await runMigrations();

  const server = http.createServer(app);

  server.listen(PORT, () => {
    logger.info({ port: PORT }, "Server listening");
  });

  const shutdown = async (signal) => {
    logger.info({ signal }, "Shutting down gracefully");

    server.close(async () => {
      try {
        await pool.end();
        logger.info("PostgreSQL pool closed");
      } catch (err) {
        logger.error({ err }, "Error closing PostgreSQL pool");
      }

      try {
        await redis.quit();
        logger.info("Redis connection closed");
      } catch (err) {
        logger.error({ err }, "Error closing Redis connection");
      }

      process.exit(0);
    });

    setTimeout(() => {
      logger.error("Forced shutdown after timeout");
      process.exit(1);
    }, 10000);
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));

  process.on("unhandledRejection", (reason) => {
    logger.error({ reason }, "Unhandled promise rejection");
  });
}

start().catch((err) => {
  logger.error({ err }, "Failed to start server");
  process.exit(1);
});
