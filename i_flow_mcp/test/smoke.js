const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { InMemoryTransport } = require("@modelcontextprotocol/sdk/inMemory.js");
const { buildServer } = require("../src/server");

async function main() {
  const server = buildServer();
  const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "smoke-test", version: "0.0.1" });

  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  const tools = await client.listTools();
  console.log(
    "tools:",
    tools.tools.map((t) => t.name)
  );

  const res = await client.callTool({ name: "i_flow_config_get", arguments: {} });
  console.log("config_get result:", JSON.stringify(res, null, 2));

  const setRes = await client.callTool({ name: "i_flow_config_set", arguments: { key: "confirm", value: "never" } });
  console.log("config_set result:", JSON.stringify(setRes, null, 2));

  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
