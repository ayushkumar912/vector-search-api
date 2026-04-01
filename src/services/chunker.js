function chunkText(text, size = 400, overlap = 80) {
  if (!text || typeof text !== "string") return [];

  const step = size - overlap;
  const chunks = [];

  for (let start = 0; start < text.length; start += step) {
    const chunk = text.slice(start, start + size).trim();
    if (chunk.length >= 20) {
      chunks.push(chunk);
    }
  }

  return chunks;
}

module.exports = { chunkText };
