// Run the Judges' Door relayer locally, against the anvil fork: node scripts/relayer-dev.ts
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

const env = readFileSync(new URL('../../contracts/.env', import.meta.url), 'utf8');
for (const line of env.split('\n')) {
  const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
  if (m && m[1] === 'RELAYER_PRIVATE_KEY') process.env.RELAYER_PRIVATE_KEY ??= m[2].trim();
}
const local = JSON.parse(readFileSync(new URL('../../contracts/deployments/local.json', import.meta.url), 'utf8'));
process.env.XLAYER_RPC_URL ??= 'http://127.0.0.1:8545';
process.env.XEAL_ADDRESS ??= local.xeal;
process.env.XEAL_PASSES ??= local.passes;
process.env.JUDGES_EVENT ??= String(local.events.judges);

const api = (await import('../api/relay.ts')) as Record<string, (r: Request) => Promise<Response> | Response>;

createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const url = `http://127.0.0.1${req.url}`;
  const handler = api[req.method ?? 'GET'];
  const response = handler
    ? await handler(
        new Request(url, {
          method: req.method,
          headers: req.headers as Record<string, string>,
          body: req.method === 'POST' ? Buffer.concat(chunks) : undefined,
        }),
      )
    : new Response('Method not allowed', { status: 405 });
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
  console.log(req.method, req.url, response.status);
}).listen(8787, '127.0.0.1', () => console.log('relayer on http://127.0.0.1:8787 for event', process.env.JUDGES_EVENT));
