const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
  selectAddress,
  mergeBypass,
  rewriteNetworkFiles,
  rebind,
} = require('./lan-network-adapter.cjs');

test('physical default route wins over the proxy tunnel and an unavailable network is refused', () => {
  const interfaces = {
    Mihomo: [{ family: 'IPv4', address: '198.18.0.1' }],
    wlp2s0: [{ family: 'IPv4', address: '6.102.129.86' }],
    eth0: [{ family: 'IPv4', address: '192.168.1.8' }],
  };
  assert.deepEqual(
    selectAddress(
      [
        { dev: 'Mihomo', metric: 0 },
        { dev: 'wlp2s0', metric: 10 },
        { dev: 'eth0', metric: 20 },
      ],
      interfaces,
    ),
    { address: '6.102.129.86', interface: 'wlp2s0' },
  );
  assert.throws(
    () => selectAddress([{ dev: 'Mihomo' }], interfaces),
    /PHYSICAL_NETWORK_UNAVAILABLE/,
  );
  assert.throws(() =>
    selectAddress([{ dev: 'eth0' }], { eth0: [{ family: 'IPv4', address: '169.254.1.2' }] }),
  );
});

test('proxy bypass removes only adapter-owned addresses and preserves user additions', () => {
  assert.deepEqual(
    mergeBypass(
      ['localhost', '192.168.0.103', 'custom.local'],
      ['192.168.0.103'],
      ['localhost'],
      '6.102.129.86',
    ),
    ['localhost', 'custom.local', '6.102.129.86'],
  );
  assert.deepEqual(
    mergeBypass(
      ['localhost', '192.168.0.103'],
      ['192.168.0.103'],
      ['localhost', '192.168.0.103'],
      '6.102.129.86',
    ),
    ['localhost', '192.168.0.103', '6.102.129.86'],
  );
});

test('ingress and fixed local entry follow the new address without changing TLS or proxy proof', () => {
  const config =
    'http {\nserver {\n listen 192.168.0.103:3489;\n server_name 192.168.0.103;\n}\n}\n';
  const proxy =
    'proxy_set_header Host 192.168.0.103:3489;\nproxy_ssl_verify on;\nproxy_set_header X-Proof opaque;\n';
  const result = rewriteNetworkFiles(
    config,
    proxy,
    'http://192.168.0.103:3489',
    '6.102.129.86',
    3489,
  );
  assert.match(result.config, /listen 127\.0\.0\.1:3489;/);
  assert.match(result.config, /return 302 http:\/\/6\.102\.129\.86:3489\$request_uri/);
  assert.match(result.config, /return 405/);
  assert.equal(result.proxy, proxy.replace('192.168.0.103', '6.102.129.86'));
  assert.deepEqual(
    rewriteNetworkFiles(result.config, result.proxy, result.origin, '6.102.129.86', 3489),
    result,
  );
  assert.throws(() =>
    rewriteNetworkFiles(config, proxy, 'http://192.168.0.103:3489', 'invalid', 3489),
  );
  assert.throws(() =>
    rewriteNetworkFiles(config, proxy, 'http://192.168.0.99:3489', '6.102.129.86', 3489),
  );
});

test('network receipt retains all other policy, rejects tampering, closure drift and a foreign issuer', async () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const runtime = {
    origin: 'http://192.168.0.103:3489',
    identity: { origin: 'http://192.168.0.103:3489', admission: { hmacKey: 'retained' } },
    receiptAuthority: { publicKey: publicKey.export({ type: 'spki', format: 'pem' }) },
    tls: { certificateFile: 'cert', privateKeyFile: 'key' },
    connections: {},
    trustedProxy: { tokenFile: 'token' },
  };
  const hash = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
  const files = {
    cert: Buffer.from('certificate'),
    key: Buffer.from('private'),
    token: Buffer.from('proof'),
  };
  const raw = Buffer.from(JSON.stringify(runtime));
  const hashes = Object.fromEntries(
    Object.entries(files).map(([file, bytes]) => [file, hash(bytes)]),
  );
  const binding = hash(JSON.stringify({ raw: hash(raw), hashes }));
  const body = {
    kind: 'READY',
    runtimeBinding: binding,
    profilePin: 'preserved',
    instanceId: 'same-instance',
  };
  const receipt = {
    body,
    signature: crypto.sign(null, Buffer.from(JSON.stringify(body)), privateKey).toString('base64'),
  };
  const signer = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const update = await rebind(
    raw,
    receipt,
    { binding, status: 'READY' },
    signer,
    async (file) => files[file],
  );
  const next = update('http://6.102.129.86:3489');
  assert.deepEqual(JSON.parse(next.runtime), {
    ...runtime,
    origin: 'http://6.102.129.86:3489',
    identity: { ...runtime.identity, origin: 'http://6.102.129.86:3489' },
  });
  assert.equal(next.receipt.body.instanceId, body.instanceId);
  assert.equal(next.receipt.body.profilePin, body.profilePin);
  assert.equal(next.receipt.body.runtimeBinding, next.journal.binding);
  assert(
    crypto.verify(
      null,
      Buffer.from(JSON.stringify(next.receipt.body)),
      publicKey,
      Buffer.from(next.receipt.signature, 'base64'),
    ),
  );
  await assert.rejects(
    rebind(
      raw,
      { ...receipt, body: { ...body, profilePin: 'forged' } },
      { binding },
      signer,
      async (file) => files[file],
    ),
    /RECEIPT_SIGNATURE_REJECTED/,
  );
  await assert.rejects(
    rebind(raw, receipt, { binding }, signer, async () => Buffer.from('changed')),
    /PRIVATE_CLOSURE_DRIFT/,
  );
  const foreign = await rebind(
    raw,
    receipt,
    { binding },
    crypto.generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }),
    async (file) => files[file],
  );
  assert.throws(() => foreign('http://6.102.129.86:3489'), /ISSUER_KEY_REJECTED/);
});
