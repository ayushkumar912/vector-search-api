const OpenAI = require("openai");
const logger = require("../utils/logger");

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const MODEL = "text-embedding-3-small";
const BATCH_SIZE = 100;
const MAX_RETRIES = 3;

async function embedBatch(inputs, attempt = 1) {
  try {
    const response = await openai.embeddings.create({
      model: MODEL,
      input: inputs,
    });
    return response.data
      .sort((a, b) => a.index - b.index)
      .map((d) => d.embedding);
  } catch (err) {
    const status = err?.status ?? err?.response?.status;
    const retryable = status === 429 || (status >= 500 && status < 600);

    if (retryable && attempt < MAX_RETRIES) {
      const delay = Math.pow(2, attempt) * 500;
      logger.warn(
        { attempt, delay, status },
        "OpenAI rate limit or server error — retrying",
      );
      await new Promise((r) => setTimeout(r, delay));
      return embedBatch(inputs, attempt + 1);
    }

    logger.error({ err, attempt }, "OpenAI embedding call failed permanently");
    const error = new Error("Embedding service unavailable");
    error.code = "EMBEDDING_FAILED";
    error.statusCode = 502;
    throw error;
  }
}

async function embed(input) {
  const isSingle = typeof input === "string";
  const inputs = isSingle ? [input] : input;

  const results = [];
  for (let i = 0; i < inputs.length; i += BATCH_SIZE) {
    const batch = inputs.slice(i, i + BATCH_SIZE);
    const embeddings = await embedBatch(batch);
    results.push(...embeddings);
  }

  return isSingle ? results[0] : results;
}

module.exports = { embed };
