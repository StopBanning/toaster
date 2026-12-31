// The Mac build's workflow (.github/workflows/mac.yml), read as text as tools/workflow.test.mjs reads the Windows one. It ran npm ci and the
// packager in the one job that held a contents: write token and the signing identity (/buggin F20, Dec 13): a dependency's install script could
// have replaced the release zips that updates trust by GitHub's digest alone, or read the identity. Now, as on Windows, nothing that runs a
// dependency's code can write to the repository or reach the identity: the build only reads; signing runs no npm and no dependency before the
// zips are made and kept; the job that puts them on the release writes, and runs only GitHub's own CLI on the zips from the artifact.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const file = new URL('../.github/workflows/mac.yml', import.meta.url);
const yml = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const at = (s) => { const i = yml.indexOf(s); assert.ok(i >= 0, `the workflow has ${JSON.stringify(s)}`); return i; };
const jobs = yml.slice(at('\njobs:\n'));
const job = (name, next) => jobs.slice(jobs.indexOf(`\n  ${name}:\n`), next ? jobs.indexOf(`\n  ${next}:\n`) : undefined);
const build = job('mac', 'sign'), sign = job('sign', 'release'), release = job('release');
const count = (text, re) => (text.match(re) || []).length;

test('three jobs, in order: the build, the signing, the release', () => {
  for (const j of ['mac', 'sign', 'release']) assert.ok(jobs.indexOf(`\n  ${j}:\n`) >= 0, j);
  assert.ok(build.length > 100 && sign.length > 100 && release.length > 100);
  assert.match(sign, /\n {4}needs: mac\n/);
  assert.match(release, /\n {4}needs: sign\n {4}if: github\.event_name == 'release'\n/);
});

test('the workflow can only read the repository; only the release job writes, and no checkout keeps a token', () => {
  assert.ok(at('\npermissions:\n  contents: read\n') < at('\njobs:\n'), 'read for the whole workflow');
  assert.equal(count(yml, /contents: write/g), 1, 'write once in all');
  assert.match(release, /\n {4}permissions:\n {6}contents: write\n/);
  assert.doesNotMatch(build + sign, /permissions:/);
  assert.equal(count(yml, /- uses: actions\/checkout@v6\n/g), count(yml, /- uses: actions\/checkout@v6\n {8}with:\n {10}persist-credentials: false\n/g), 'every checkout leaves no token in .git/config');
  assert.doesNotMatch(release, /actions\/checkout|npm |node /, 'the release job runs none of the repository\'s code');
});

test('npm and the dependencies run only in the build, which can reach neither GitHub as the repository nor the signing identity', () => {
  assert.match(build, /- run: npm ci\n/);
  assert.match(build, /- run: npm run package:mac\n/);
  assert.doesNotMatch(build, /\bgh (release|api)\b|GH_TOKEN|github\.token|secrets\./);
  assert.doesNotMatch(sign + release, /npm (ci|install|run)|setup-node/, 'no npm after the build');
  assert.equal(count(yml, /secrets\./g), 2, 'the identity and its password, in one place');
  assert.match(sign, /MAC_SIGN_P12: \$\{\{ secrets\.MAC_SIGN_P12 \}\}\n {10}MAC_SIGN_PASSWORD: \$\{\{ secrets\.MAC_SIGN_PASSWORD \}\}\n/);
  assert.doesNotMatch(sign, /\bgh (release|api)\b|GH_TOKEN|github\.token/);
});

test('the apps go from the build to the signing whole (a tar keeps the links and modes an .app needs)', () => {
  assert.match(build, /tar -cf mac-apps\.tar dist\/Toaster-darwin-arm64 dist\/Toaster-darwin-x64 dist\/Toaster-darwin-universal\n/);
  assert.match(build, /name: toaster-mac-apps\n/);
  assert.match(sign, /name: toaster-mac-apps\n/);
  assert.match(sign, /tar -xf mac-apps\.tar\n/);
});

test('the signing is what it was: the identity, the checks, the three zips; kept before the app is started, the screenshot kept apart', () => {
  assert.match(sign, /source tools\/release\/mac-signing\.sh\n/);
  assert.match(sign, /codesign --force --deep "\$\{KC\[@\]\}" --sign "\$ID" "\$APP"\n/);
  assert.match(sign, /codesign --verify --deep --strict --verbose=2 "\$APP"\n/);
  assert.match(sign, /ditto -c -k --sequesterRsrc --keepParent "\$APP" "Toaster-\$V-mac-\$ARCH\.zip"\n/);
  const kept = sign.indexOf('name: toaster-mac\n'), started = sign.indexOf('- name: Start it, and a screenshot 25 s in');
  assert.ok(kept > 0 && started > kept, 'the zips are kept before the app (and the dependencies in it) runs');
  assert.match(sign, /name: toaster-mac-shot\n/);
});

test('the release job uploads the three zips from the artifact and checks GitHub\'s digest of each', () => {
  assert.match(release, /- uses: actions\/download-artifact@v6\n {8}with:\n {10}name: toaster-mac\n/);
  assert.equal(count(yml, /gh release upload/g), 1);
  assert.match(release, /for ARCH in arm64 x64 universal; do/);
  assert.match(release, /No GitHub SHA-256 digest for/);
  assert.match(release, /GH_TOKEN: \$\{\{ github\.token \}\}\n {10}GH_REPO: \$\{\{ github\.repository \}\}\n/, 'a job with no checkout names the repository for gh');
  assert.match(yml, /on:\n {2}release:\n {4}types: \[published\]\n {2}push:\n {4}branches: \[mac-build\]\n/, 'the same triggers');
});

const lint = spawnSync('actionlint', ['-version'], { encoding: 'utf8' });
test('actionlint finds nothing wrong with it', { skip: lint.status !== 0 && 'no actionlint here' }, () => {
  const run = spawnSync('actionlint', [fileURLToPath(file)], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
});
