'use strict';

const path = require('node:path');

module.exports = {
  content: [
    path.join(__dirname, '..', 'firmware-esp32s3', 'data', 'index.html'),
    path.join(__dirname, '..', 'firmware-esp32s3', 'data', 'assets', 'js', '**', '*.js'),
  ],
  theme: {
    extend: {},
  },
  plugins: [],
};
