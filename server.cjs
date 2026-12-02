'use strict';
const server = require('./src/server.cjs');

if (require.main === module) {
  const port = Number(process.env.DJBOARD_PORT) || 9382;
  server.createServer().listen(port, '127.0.0.1', () => console.log('Relay: http://127.0.0.1:' + port));
}

module.exports = server;
