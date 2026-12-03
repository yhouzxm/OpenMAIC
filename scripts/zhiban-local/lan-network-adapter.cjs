#!/usr/bin/env node
/* Local operator: follow the physical default route without changing Identity policy or data. */
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const runFile = promisify(execFile);
const digest = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function run(command, args, options = {}) {
  return (
    await runFile(command, args, { timeout: 90000, maxBuffer: 1024 * 1024, ...options })
  ).stdout.trim();
}
async function privateFile(file) {
  const stat = await fs.lstat(file);
  assert(
    stat.isFile() && stat.uid === process.getuid() && !(stat.mode & 0o077),
    'PRIVATE_FILE_REQUIRED',
  );
  return fs.readFile(file);
}
async function save(file, value) {
  const pending = file + '.' + crypto.randomUUID();
  await fs.writeFile(
    pending,
    typeof value === 'string' || Buffer.isBuffer(value)
      ? value
      : JSON.stringify(value, null, 2) + '\n',
    { mode: 0o600, flag: 'wx' },
  );
  await fs.rename(pending, file);
}
function selectAddress(routes, interfaces) {
  for (const route of [...routes].sort((a, b) => (a.metric || 0) - (b.metric || 0))) {
    if (!route.dev || /^(lo$|tun|tap|mihomo|docker|veth|br-|wg)/i.test(route.dev)) continue;
    const addresses = (interfaces[route.dev] || []).filter(
      (item) => item.family === 'IPv4' && !item.internal && net.isIPv4(item.address),
    );
    const item = addresses.find((item) => item.address === route.prefsrc) || addresses[0];
    if (item && !/^(127\.|169\.254\.|0\.)/.test(item.address))
      return { address: item.address, interface: route.dev };
  }
  throw Error('PHYSICAL_NETWORK_UNAVAILABLE');
}
function mergeBypass(current, managed, baseline, address) {
  return [
    ...new Set([
      ...current.filter((item) => !managed.includes(item) || baseline.includes(item)),
      address,
    ]),
  ];
}
function rewriteNetworkFiles(config, proxy, oldOrigin, address, port) {
  assert(net.isIPv4(address), 'IPV4_REQUIRED');
  const old = new URL(oldOrigin);
  assert(
    old.protocol === 'http:' && net.isIPv4(old.hostname) && Number(old.port) === port,
    'EXPLICIT_HTTP_IP_ORIGIN_REQUIRED',
  );
  const origin = `http://${address}:${port}`;
  let clean = config.replace(
    /\n?# ZHIBAN_LOCAL_ENTRY_BEGIN[\s\S]*?# ZHIBAN_LOCAL_ENTRY_END\n?/g,
    '\n',
  );
  const listen = `listen ${old.hostname}:${port};`;
  const name = `server_name ${old.hostname};`;
  assert(
    clean.split(listen).length === 2 && clean.split(name).length === 2,
    'KNOWN_NGINX_ENDPOINT_REQUIRED',
  );
  clean = clean
    .replace(listen, `listen ${address}:${port};`)
    .replace(name, `server_name ${address};`);
  const host = `proxy_set_header Host ${old.host};`;
  assert(proxy.split(host).length === 2, 'KNOWN_PROXY_HOST_REQUIRED');
  const end = clean.lastIndexOf('}');
  assert(end >= 0 && !clean.slice(end + 1).trim(), 'KNOWN_NGINX_HTTP_BLOCK_REQUIRED');
  const local = `# ZHIBAN_LOCAL_ENTRY_BEGIN\nserver {\n listen 127.0.0.1:${port};\n server_name localhost 127.0.0.1;\n if ($request_method !~ ^(GET|HEAD)$) { return 405; }\n location = / { return 302 ${origin}/zhiban; }\n location /zhiban { return 302 ${origin}$request_uri; }\n location / { return 404; }\n}\n# ZHIBAN_LOCAL_ENTRY_END`;
  return {
    origin,
    config: clean.slice(0, end).trimEnd() + '\n' + local + '\n}\n',
    proxy: proxy.replace(host, `proxy_set_header Host ${address}:${port};`),
  };
}
async function rebind(raw, receipt, journal, key, include) {
  const runtime = JSON.parse(raw);
  const publicKey = crypto.createPublicKey(runtime.receiptAuthority.publicKey);
  assert(
    crypto.verify(
      null,
      Buffer.from(JSON.stringify(receipt.body)),
      publicKey,
      Buffer.from(receipt.signature, 'base64'),
    ),
    'RECEIPT_SIGNATURE_REJECTED',
  );
  assert.equal(journal.binding, receipt.body.runtimeBinding, 'JOURNAL_BINDING_REJECTED');
  const hashes = {};
  for (const file of [
    runtime.tls.certificateFile,
    runtime.tls.privateKeyFile,
    ...(runtime.trustedProxy ? [runtime.trustedProxy.tokenFile] : []),
    ...Object.values(runtime.connections).flatMap((item) => [
      item.credentialFile,
      ...(item.caFile ? [item.caFile] : []),
    ]),
    ...(runtime.serviceEnvironment
      ? [runtime.serviceEnvironment.file, ...Object.keys(runtime.serviceEnvironment.files)]
      : []),
  ])
    hashes[file] = digest(await include(file));
  const binding = (bytes) => digest(JSON.stringify({ raw: digest(bytes), hashes }));
  assert.equal(binding(raw), journal.binding, 'PRIVATE_CLOSURE_DRIFT');
  assert.equal(runtime.identity.origin, runtime.origin, 'IDENTITY_ORIGIN_DRIFT');
  return (origin) => {
    const bytes = Buffer.from(
      JSON.stringify({ ...runtime, origin, identity: { ...runtime.identity, origin } }, null, 2) +
        '\n',
    );
    const body = {
      ...receipt.body,
      runtimeBinding: binding(bytes),
      issuedAt: new Date().toISOString(),
    };
    const signature = crypto.sign(
      null,
      Buffer.from(JSON.stringify(body)),
      crypto.createPrivateKey(key),
    );
    assert(
      crypto.verify(null, Buffer.from(JSON.stringify(body)), publicKey, signature),
      'ISSUER_KEY_REJECTED',
    );
    return {
      runtime: bytes,
      receipt: { body, signature: signature.toString('base64') },
      journal: { ...journal, binding: body.runtimeBinding },
    };
  };
}
async function bypass() {
  const raw = await run('gsettings', ['get', 'org.gnome.system.proxy', 'ignore-hosts']);
  const output = await runFile('python3', [
    '-c',
    'import ast,json,sys;print(json.dumps(ast.literal_eval(sys.argv[1].removeprefix("@as "))))',
    raw,
  ]);
  return JSON.parse(output.stdout);
}
const setBypass = (items) =>
  run('gsettings', ['set', 'org.gnome.system.proxy', 'ignore-hosts', JSON.stringify(items)]);
async function health(origin, previous) {
  for (const [route, status] of [
    ['/zhiban', 200],
    ['/api/zhiban/platform', 401],
  ]) {
    const response = await fetch(origin + route, {
      headers: { 'x-zhiban-request': 'identity-v1' },
      signal: AbortSignal.timeout(10000),
      redirect: 'manual',
    });
    assert.equal(response.status, status, 'HTTP_HEALTH_REJECTED');
    await response.body?.cancel();
  }
  for (const source of [...new Set([origin, previous])]) {
    const response = await fetch(origin + '/api/zhiban/identity/login', {
      method: 'POST',
      headers: {
        origin: source,
        'content-type': 'application/json',
        'x-zhiban-request': 'identity-v1',
      },
      body: '{}',
      signal: AbortSignal.timeout(10000),
    });
    assert(
      source === origin ? [400, 401].includes(response.status) : response.status === 403,
      'ORIGIN_BOUNDARY_REJECTED',
    );
    await response.body?.cancel();
  }
}
async function apply(configFile) {
  const c = JSON.parse(await privateFile(configFile));
  assert.equal(c.kind, 'ZHIBAN_LOCAL_LAN_NETWORK_V1');
  assert.equal(c.port, 3489);
  const selected = selectAddress(
    JSON.parse(await run('ip', ['-j', '-4', 'route', 'show', 'default'])),
    os.networkInterfaces(),
  );
  const raw = await privateFile(c.runtimeFile),
    runtime = JSON.parse(raw);
  const instance = runtime.stateDirectory;
  assert(
    runtime.address === '127.0.0.1' && runtime.trustedProxy?.address === '127.0.0.1',
    'LOOPBACK_HOST_REQUIRED',
  );
  assert((await fs.lstat(path.join(instance, 'control.sock'))).isSocket(), 'RUNNING_HOST_REQUIRED');
  await assert.rejects(fs.access(path.join(instance, 'MAINTENANCE.json')), { code: 'ENOENT' });
  const prior = JSON.parse(
    await fs.readFile(path.join(c.stateRoot, 'state.json'), 'utf8').catch((error) => {
      if (error.code === 'ENOENT') return '{"managedProxy":[]}';
      throw error;
    }),
  );
  const currentBypass = await bypass();
  const nextBypass = mergeBypass(
    currentBypass,
    prior.managedProxy || [],
    c.initialBypass,
    selected.address,
  );
  const config = await privateFile(c.nginxConfig),
    proxy = await privateFile(c.proxyInclude);
  const rendered = rewriteNetworkFiles(
    config.toString(),
    proxy.toString(),
    runtime.origin,
    selected.address,
    c.port,
  );
  const changed = rendered.origin !== runtime.origin;
  const ingressChanged =
    config.toString() !== rendered.config || proxy.toString() !== rendered.proxy;
  const proxyChanged = JSON.stringify(currentBypass) !== JSON.stringify(nextBypass);
  if (!changed && !ingressChanged && !proxyChanged)
    return { status: 'UNCHANGED', origin: runtime.origin };
  const profileBytes = await privateFile(runtime.profileFile);
  assert.equal(digest(profileBytes), runtime.profilePin, 'SOURCE_PROFILE_REJECTED');
  const release = path.join(path.dirname(runtime.profileFile), 'release');
  const host = path.join(release, '.zhiban-host/host.mjs');
  assert.equal(
    digest(await fs.readFile(host)),
    JSON.parse(profileBytes).sourceHashes['.zhiban-host/host.mjs'],
    'HOST_SOURCE_REJECTED',
  );
  const receiptFile = path.join(instance, 'RECEIPT.json'),
    journalFile = path.join(instance, 'INSTALLATION.json');
  const receiptBytes = await privateFile(receiptFile),
    journalBytes = await privateFile(journalFile);
  const sign = await rebind(
    raw,
    JSON.parse(receiptBytes),
    JSON.parse(journalBytes),
    await privateFile(c.receiptKeyFile),
    (file) => fs.readFile(file),
  );
  const next = changed ? sign(rendered.origin) : null;
  const stage = await fs.mkdtemp(path.join(c.stateRoot, 'change-'));
  const originals = [
    [c.runtimeFile, raw],
    [receiptFile, receiptBytes],
    [journalFile, journalBytes],
    [c.nginxConfig, config],
    [c.proxyInclude, proxy],
  ];
  for (const [index, [, bytes]] of originals.entries())
    await save(path.join(stage, 'before-' + index), bytes);
  await save(path.join(stage, 'proxy-before.json'), currentBypass);
  await save(path.join(stage, 'nginx-next.conf'), rendered.config);
  await run(c.nginxBinary, ['-t', '-c', path.join(stage, 'nginx-next.conf')]);
  const operationLock = path.join(instance, '.operation-lock');
  await fs.mkdir(operationLock, { mode: 0o700 });
  let stopped = false,
    edited = false;
  const unchanged = async () => {
    for (const [file, bytes] of originals)
      assert.equal(
        digest(await fs.readFile(file)),
        digest(bytes),
        'CONCURRENT_CONFIGURATION_CHANGE',
      );
  };
  const start = async () => {
    await run('systemctl', ['--user', 'stop', c.hostUnit + '.service']).catch(() => {});
    await run('systemd-run', [
      '--user',
      '--collect',
      '--unit=' + c.hostUnit,
      '--property=WorkingDirectory=' + release,
      c.nodeBinary,
      host,
      c.runtimeFile,
    ]);
    await run(c.nodeBinary, [host, '--ready', c.runtimeFile]);
  };
  try {
    await unchanged();
    if (changed) {
      await run(c.nodeBinary, [host, '--stop', c.runtimeFile]);
      stopped = true;
      await unchanged();
      edited = true;
      await save(c.runtimeFile, next.runtime);
      await save(receiptFile, next.receipt);
      await save(journalFile, next.journal);
      await start();
    }
    if (ingressChanged) {
      if (!edited) await unchanged();
      edited = true;
      await save(c.proxyInclude, rendered.proxy);
      await save(c.nginxConfig, rendered.config);
      await run(c.nginxBinary, ['-s', 'reload', '-c', c.nginxConfig]);
    }
    if (proxyChanged) await setBypass(nextBypass);
    // nginx reload is asynchronous; wait for the new workers rather than undo a valid switch.
    let ready = false;
    for (let attempt = 0; attempt < 20; attempt++) {
      try {
        await health(rendered.origin, runtime.origin);
        const redirect = await fetch(`http://127.0.0.1:${c.port}/zhiban`, {
          redirect: 'manual',
          signal: AbortSignal.timeout(10000),
        });
        const status = redirect.status,
          target = redirect.headers.get('location');
        await redirect.body?.cancel();
        assert.equal(status, 302, 'LOCAL_ENTRY_REJECTED');
        assert.equal(target, rendered.origin + '/zhiban', 'LOCAL_ENTRY_TARGET_REJECTED');
        ready = true;
        break;
      } catch (error) {
        if (attempt === 19) throw error;
        await delay(250);
      }
    }
    assert(ready, 'NETWORK_HEALTH_REJECTED');
    await save(path.join(c.stateRoot, 'state.json'), {
      managedProxy: [selected.address],
      interface: selected.interface,
      origin: rendered.origin,
      updatedAt: new Date().toISOString(),
    });
    await save(path.join(c.stateRoot, 'current-url.txt'), rendered.origin + '/zhiban\n');
    await save(path.join(stage, 'result.json'), { status: 'APPLIED', origin: rendered.origin });
    return { status: 'APPLIED', origin: rendered.origin };
  } catch (error) {
    if (stopped)
      await run('systemctl', ['--user', 'stop', c.hostUnit + '.service']).catch(() => {});
    if (edited) for (const [file, bytes] of originals) await save(file, bytes);
    if (proxyChanged) await setBypass(currentBypass);
    if (stopped) {
      if (!edited) await unchanged();
      await start();
    }
    if (edited) await run(c.nginxBinary, ['-s', 'reload', '-c', c.nginxConfig]);
    await save(path.join(stage, 'result.json'), { status: 'ROLLED_BACK' });
    throw error;
  } finally {
    await fs.rmdir(operationLock);
  }
}
async function main() {
  process.umask(0o077);
  const [mode, configFile] = process.argv.slice(2);
  assert(
    ['sync', 'watch', '_apply'].includes(mode) && path.isAbsolute(configFile || ''),
    'USE_SYNC_OR_WATCH_PRIVATE_CONFIG',
  );
  const c = JSON.parse(await privateFile(configFile));
  const state = await fs.lstat(c.stateRoot);
  assert(
    state.isDirectory() && state.uid === process.getuid() && !(state.mode & 0o077),
    'PRIVATE_STATE_REQUIRED',
  );
  if (mode === '_apply') {
    console.log(JSON.stringify(await apply(configFile)));
    return;
  }
  const sync = async () =>
    JSON.parse(
      await run(
        'flock',
        [
          '--exclusive',
          '--nonblock',
          path.join(c.stateRoot, 'adapter.lock'),
          process.execPath,
          __filename,
          '_apply',
          configFile,
        ],
        { timeout: 0 },
      ),
    );
  if (mode === 'sync') {
    console.log(JSON.stringify(await sync()));
    return;
  }
  let last = '',
    candidate = '';
  for (;;) {
    try {
      const selected = selectAddress(
        JSON.parse(await run('ip', ['-j', '-4', 'route', 'show', 'default'])),
        os.networkInterfaces(),
      );
      if (candidate === selected.address) {
        const result = await sync();
        const message = JSON.stringify(result);
        if (message !== last && result.status !== 'UNCHANGED') console.log(message);
        last = message;
      }
      candidate = selected.address;
    } catch {
      if (last !== 'NETWORK_ADAPTER_WAITING') console.error('NETWORK_ADAPTER_WAITING');
      last = 'NETWORK_ADAPTER_WAITING';
    }
    await delay(5000);
  }
}
module.exports = { selectAddress, mergeBypass, rewriteNetworkFiles, rebind };
if (require.main === module)
  void main().catch(async (error) => {
    const detail = String(error.stderr || error.message || error.code || '').trim();
    const code =
      detail.match(/(?:^|\n)(?:LAN_NETWORK_ADAPTATION_REFUSED )?([A-Z][A-Z0-9_]{2,80})$/)?.[1] ||
      'OPERATION_REJECTED';
    if (process.env.ZHIBAN_NETWORK_PRIVATE_DIAGNOSTIC) {
      const file =
        process.env.ZHIBAN_NETWORK_PRIVATE_DIAGNOSTIC +
        (process.argv[2] === '_apply' ? '' : '.launcher');
      await save(file, String(error.stack || error)).catch(() => {});
    }
    console.error('LAN_NETWORK_ADAPTATION_REFUSED ' + code);
    process.exitCode = 1;
  });
