import { pathToFileURL } from 'node:url';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

export function createEchoServer(onCall = () => {}) {
  const server = new Server({ name: 'w-harness-echo', version: '1.0.0' }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [{
      name: 'echo', description: 'Repeat a short string.',
      inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
    }],
  }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const text = params.arguments?.text;
    if (params.name !== 'echo' || typeof text !== 'string') throw new Error('Choose echo and provide text.');
    onCall(text);
    return { content: [{ type: 'text', text: `Echo: ${text}` }] };
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await createEchoServer().connect(new StdioServerTransport());
}
