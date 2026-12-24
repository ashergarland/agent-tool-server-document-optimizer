import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  materializeNpmLocalArtifact,
  NpmArtifactMaterializationError,
  verifyNpmLocalArtifact,
} from '@agent-tool-platform/runtime/artifacts';
import { runNpmLocalArtifactConformance } from '@agent-tool-platform/testkit/local-artifact';

const root = fileURLToPath(new URL('../', import.meta.url));
const npm = process.env['npm_execpath'];
const lifecycle = ['preinstall', 'install', 'postinstall', 'preprepare', 'prepare', 'postprepare'];
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};
const runNpm = (args, cwd = root) => {
  assert(npm, 'Run artifact conformance through npm');
  const result = spawnSync(process.execPath, [npm, ...args], {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
  });
  if (result.error) throw result.error;
  assert(result.status === 0, `npm ${args.join(' ')} failed:\n${result.stdout}${result.stderr}`);
  return result.stdout;
};
const pack = (cwd, destination) => {
  const result = JSON.parse(
    runNpm(['pack', '--ignore-scripts', '--json', '--pack-destination', destination], cwd),
  );
  assert(result.length === 1, 'Expected one packed archive');
  return { ...result[0], path: join(destination, result[0].filename) };
};
const rejects = async (code, operation) => {
  try {
    await operation();
  } catch (error) {
    assert(
      error instanceof NpmArtifactMaterializationError && error.code === code,
      `Expected ${code}, got ${String(error)}`,
    );
    return;
  }
  throw new Error(`Expected ${code}`);
};

const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const bins = Object.entries(manifest.bin ?? {});
assert(bins.length === 1, 'Expected one bin');
const [binName, binTarget] = bins[0];
assert(
  lifecycle.every((name) => manifest.scripts?.[name] === undefined),
  'Install scripts found',
);
const temp = await realpath(await mkdtemp(join(tmpdir(), 'document-optimizer-artifact-')));
try {
  const outside = relative(root, temp);
  assert(outside.startsWith('..') || isAbsolute(outside), 'Consumer must be outside the checkout');
  runNpm(['run', 'build']);
  const archive = pack(root, temp);
  assert(archive.name === manifest.name && archive.version === manifest.version, 'Wrong package');
  assert(
    archive.files.some(({ path }) => path === binTarget),
    'Bin missing from archive',
  );
  assert(!archive.files.some(({ path }) => path === 'binding.gyp'), 'Native build hook found');
  const integrity = `sha512-${createHash('sha512')
    .update(await readFile(archive.path))
    .digest('base64')}`;
  assert(integrity === archive.integrity, 'Archive integrity mismatch');
  const spec = {
    packageName: manifest.name,
    version: manifest.version,
    binName,
    integrity,
    lifecycleScripts: 'forbidden',
  };
  const consumer = async (name, path = archive.path) => {
    const directory = join(temp, name);
    await mkdir(directory);
    return { root: directory, source: { kind: 'archive', path }, npmCliPath: npm };
  };
  const options = await consumer('prepared');
  const prepared = await materializeNpmLocalArtifact(spec, options);
  const installed = join(
    options.root,
    ...prepared.layout.split('/'),
    'node_modules',
    ...manifest.name.split('/'),
  );
  const installedManifest = JSON.parse(await readFile(join(installed, 'package.json'), 'utf8'));
  assert(
    prepared.launch.entrypointPath === join(installed, binTarget),
    'Wrong prepared entrypoint',
  );
  assert(prepared.verification.integrity === integrity, 'Wrong prepared integrity');
  assert(
    installedManifest.name === manifest.name &&
      installedManifest.version === manifest.version &&
      installedManifest.bin?.[binName] === binTarget &&
      lifecycle.every((name) => installedManifest.scripts?.[name] === undefined),
    'Wrong installed package identity or lifecycle scripts',
  );
  const result = await runNpmLocalArtifactConformance({
    spec,
    materialization: await consumer('conformance'),
    expectedOutput: '',
  });
  await rejects('integrity-mismatch', async () =>
    materializeNpmLocalArtifact(
      { ...spec, integrity: `sha512-${createHash('sha512').update('other').digest('base64')}` },
      await consumer('bad-integrity'),
    ),
  );
  await rejects('not-materialized', async () =>
    verifyNpmLocalArtifact(spec, await consumer('unprepared')),
  );
  await rejects('invalid-input', () =>
    materializeNpmLocalArtifact(spec, {
      root: 'relative-root',
      source: { kind: 'archive', path: archive.path },
      npmCliPath: npm,
    }),
  );
  await rejects('invalid-input', async () =>
    materializeNpmLocalArtifact(
      { ...spec, lifecycleScripts: 'allowed' },
      await consumer('allowed-scripts'),
    ),
  );

  const probeRoot = join(temp, 'probe');
  await mkdir(probeRoot);
  const marker = 'lifecycle-ran';
  const script = `node -e "require('node:fs').writeFileSync('${marker}', '')"`;
  await writeFile(
    join(probeRoot, 'package.json'),
    JSON.stringify({
      name: 'document-optimizer-lifecycle-probe',
      version: '1.0.0',
      bin: { 'document-optimizer-lifecycle-probe': 'cli.js' },
      scripts: { preinstall: script, install: script, postinstall: script },
    }),
  );
  await writeFile(join(probeRoot, 'cli.js'), "process.stdout.write('probe');\n");
  const probe = pack(probeRoot, temp);
  const probeResult = await runNpmLocalArtifactConformance({
    spec: {
      packageName: probe.name,
      version: probe.version,
      binName: 'document-optimizer-lifecycle-probe',
      integrity: probe.integrity,
      lifecycleScripts: 'forbidden',
    },
    materialization: await consumer('lifecycle', probe.path),
    expectedOutput: 'probe',
    lifecycleMarkerName: marker,
  });
  process.stdout.write(
    `Local artifact: ${result.checks.length} checks, ${probeResult.checks.length} lifecycle checks, 4 negative checks.\n`,
  );
} finally {
  await rm(temp, { recursive: true, force: true, maxRetries: 3 });
}
