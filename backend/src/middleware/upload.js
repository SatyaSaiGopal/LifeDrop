const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const multer = require('multer');
const config = require('../config/env');
const ApiError = require('../utils/ApiError');

// Vercel serverless functions have a read-only filesystem except /tmp.
const UPLOAD_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), 'lifedrop-uploads')
  : path.join(__dirname, '..', '..', 'uploads');
try {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
} catch {
  // Ignore if filesystem is read-only outside serverless runtime.
}

const ALLOWED = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    // Random name: never trust or persist the client-supplied filename.
    const ext = ALLOWED[file.mimetype] || '.bin';
    cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: config.uploads.maxBytes, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED[file.mimetype]) {
      return cb(ApiError.badRequest('Only JPEG, PNG or WebP images are allowed'));
    }
    return cb(null, true);
  },
});

/** Public URL for a stored file, served by the API under /uploads. */
function publicUrlFor(filename) {
  return `/uploads/${filename}`;
}

module.exports = { upload, UPLOAD_DIR, publicUrlFor };
