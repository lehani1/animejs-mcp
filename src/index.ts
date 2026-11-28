#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createAnimeJsMcpServer } from './server.js';

async function main() {
  const server = createAnimeJsMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('Fatal error starting animejs-mcp:', err);
  process.exit(1);
});
