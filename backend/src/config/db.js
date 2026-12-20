const mongoose = require('mongoose');
const config = require('./env');
const logger = require('../utils/logger');

let inFlightPromise = null;
let connectedUri = null;
let indexesPromise = null;

/**
 * Single shared Mongo connection. Reuses active connections in serverless
 * runtimes and deduplicates concurrent cold-start connection attempts.
 */
async function connect(uri = config.mongoUri) {
  mongoose.set('strictQuery', true);

  if (mongoose.connection.readyState === 1 && connectedUri === uri) {
    return mongoose.connection;
  }

  if (inFlightPromise && connectedUri === uri) {
    return inFlightPromise;
  }

  if (mongoose.connection.readyState !== 0 && connectedUri !== uri) {
    await mongoose.disconnect();
  }

  connectedUri = uri;
  indexesPromise = null;
  inFlightPromise = mongoose
    .connect(uri, {
      serverSelectionTimeoutMS: 10000,
      autoIndex: !config.isProduction, // build indexes automatically outside prod
    })
    .then((m) => {
      logger.info(`MongoDB connected (${m.connection.name})`);
      inFlightPromise = null;
      return m.connection;
    })
    .catch((err) => {
      inFlightPromise = null;
      connectedUri = null;
      throw err;
    });

  return inFlightPromise;
}

/**
 * Idempotently ensure schema indexes (including 2dsphere geo indexes) exist
 * once per process when autoIndex is disabled in production.
 */
async function ensureIndexes() {
  if (mongoose.connection.readyState !== 1) return;
  if (!indexesPromise) {
    indexesPromise = Promise.all(
      Object.values(mongoose.models).map((model) => model.createIndexes())
    ).catch((err) => {
      indexesPromise = null;
      throw err;
    });
  }
  return indexesPromise;
}

async function disconnect() {
  inFlightPromise = null;
  connectedUri = null;
  indexesPromise = null;
  await mongoose.disconnect();
}

module.exports = { connect, ensureIndexes, disconnect, mongoose };
