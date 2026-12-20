const { connect, ensureIndexes } = require('../backend/src/config/db');
const { createApp } = require('../backend/src/app');

const app = createApp();

/**
 * Vercel Serverless Function entrypoint for all /api/* routes.
 * Reuses the cached MongoDB connection across warm invocations.
 */
module.exports = async (req, res) => {
  try {
    await connect();
    await ensureIndexes();
    return app(req, res);
  } catch (err) {
    console.error('[api] Serverless initialization error:', err.message);
    return res.status(500).json({
      success: false,
      error: { message: 'Service temporarily unavailable. Please try again shortly.', code: 500 },
    });
  }
};
