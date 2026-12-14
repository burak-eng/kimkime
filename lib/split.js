// Bölüşme algoritması ortak çekirdekte (public/shared/core.js): sunucu ve telefon aynı kodu kullanır.
const { computeShares, SplitError, SPLIT_TYPES } = require('../public/shared/core.js');

module.exports = { computeShares, SplitError, SPLIT_TYPES };
