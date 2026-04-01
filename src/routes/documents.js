const { Router } = require('express');
const { deleteDocument } = require('../services/vectorStore');
const { deleteByPattern } = require('../services/cache');

const router = Router();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// DELETE /documents/:id
router.delete('/:id', async (req, res, next) => {
  const { id } = req.params;

  if (!UUID_RE.test(id)) {
    const err = new Error('id must be a valid UUID');
    err.code = 'VALIDATION_ERROR';
    return next(err);
  }

  const deleted = await deleteDocument(id);

  if (!deleted) {
    const err = new Error('Document not found');
    err.code = 'NOT_FOUND';
    return next(err);
  }

  // Invalidate search cache for this namespace
  await deleteByPattern(`search:*`);

  res.json({ deleted: true, id: deleted.id });
});

module.exports = router;
