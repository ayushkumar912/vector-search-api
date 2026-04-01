CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE IF NOT EXISTS documents (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  namespace   TEXT        NOT NULL DEFAULT 'default',
  content     TEXT        NOT NULL,
  embedding   vector(1536),
  metadata    JSONB       NOT NULL DEFAULT '{}',
  source_url  TEXT,
  chunk_index INTEGER     NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- HNSW index for fast approximate nearest neighbour search
-- m=16 (connections per node), ef_construction=64 (build quality)
CREATE INDEX IF NOT EXISTS documents_embedding_hnsw
  ON documents
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

-- Index for namespace filtering
CREATE INDEX IF NOT EXISTS documents_namespace_idx ON documents (namespace);

-- GIN index for JSONB metadata filtering
CREATE INDEX IF NOT EXISTS documents_metadata_gin ON documents USING gin (metadata);
