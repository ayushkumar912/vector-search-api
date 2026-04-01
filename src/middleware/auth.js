const validKeys = new Set(
  (process.env.API_KEYS || "")
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean),
);

function auth(req, res, next) {
  if (req.path === "/health" && req.method === "GET") {
    return next();
  }

  const header = req.headers["authorization"] ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : null;

  if (!token || !validKeys.has(token)) {
    return res
      .status(401)
      .json({ error: "Invalid or missing API key", code: "UNAUTHORIZED" });
  }

  req.apiKey = token;
  next();
}

module.exports = auth;
