#!/usr/bin/env node
const { main } = require("../src/server");

main().catch((e) => {
  console.error("[i-flow-mcp] fatal:", e);
  process.exit(1);
});
