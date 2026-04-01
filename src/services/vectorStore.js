const { pool } = require("../db/pool");

async function insertDocuments(rows) {
  if (rows.length === 0) return [];

  const values = [];
  const placeholders = rows.map((row, i) => {
    const base = i * 6;
    values.push(
      row.content,
      `[${row.embedding.join(",")}]`,
      row.namespace,
      JSON.stringify(row.metadata ?? {}),
      row.source_url ?? null,
      row.chunk_index,
    );
    return `($${base + 1}, $${base + 2}::vector, $${base + 3}, $${base + 4}::jsonb, $${base + 5}, $${base + 6})`;
  });

  const sql = `
    INSERT INTO documents (content, embedding, namespace, metadata, source_url, chunk_index)
    VALUES ${placeholders.join(", ")}
    RETURNING id
  `;

  const { rows: inserted } = await pool.query(sql, values);
  return inserted;
}

async function searchDocuments({
  embedding,
  namespace,
  topK,
  filters,
  minScore,
}) {
  const vectorLiteral = `[${embedding.join(",")}]`;
  const filtersJson = filters ? JSON.stringify(filters) : null;

  const sql = `
    SELECT
      id,
      content,
      metadata,
      namespace,
      source_url,
      created_at,
      1 - (embedding <=> $1::vector) AS score
    FROM documents
    WHERE namespace = $2
      AND ($3::jsonb IS NULL OR metadata @> $3)
      AND 1 - (embedding <=> $1::vector) >= $4
    ORDER BY embedding <=> $1::vector
    LIMIT $5
  `;

  const { rows } = await pool.query(sql, [
    vectorLiteral,
    namespace,
    filtersJson,
    minScore,
    topK,
  ]);

  return rows;
}

async function deleteDocument(id) {
  const { rows } = await pool.query(
    "DELETE FROM documents WHERE id = $1 RETURNING id, namespace",
    [id],
  );
  return rows[0] ?? null;
}

async function listNamespaces() {
  const { rows } = await pool.query(
    "SELECT namespace, COUNT(*)::int AS count FROM documents GROUP BY namespace ORDER BY namespace",
  );
  return rows;
}

async function getNamespaceStats(namespace) {
  const { rows } = await pool.query(
    `SELECT
       COUNT(*)::int AS "documentCount",
       MIN(created_at) AS "oldestDocument",
       MAX(created_at) AS "newestDocument"
     FROM documents
     WHERE namespace = $1`,
    [namespace],
  );
  if (!rows[0] || rows[0].documentCount === 0) return null;
  return { namespace, ...rows[0] };
}

module.exports = {
  insertDocuments,
  searchDocuments,
  deleteDocument,
  listNamespaces,
  getNamespaceStats,
};
