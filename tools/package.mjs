// Packages Toaster for the OS you're on, or the one named: win32, darwin, linux.
// The Mac build compiles the Swift helpers first (Intel and Apple silicon).
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const asked = (process.argv[2] || process.platform).toLowerCase();
const platform = asked === 'mac' || asked === 'osx' ? 'darwin' : asked === 'win' || asked === 'windows' ? 'win32' : asked;

function run(cmd, args) {
  const result = spawnSync(cmd, args, { cwd: root, stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

if (platform !== 'darwin' && platform !== 'win32' && platform !== 'linux') {
  console.error(`package: ${platform} is not a Toaster target (win32, darwin, or linux)`);
  process.exit(1);
}

// The voice splitter's model must be in the app before it is packaged: without it the export's voice-led tune and the song rebuilt from its own sounds quietly do nothing for
// everyone who installs the package (Nov 15: a hand-packaged build went to Colin's Mac without it). Its SHA-256 is the one tools/fetch-splitter.mjs holds (read from there, so
// the two can't disagree); a missing or different file stops the package before anything is built, and says the one command that puts it right.
{
  const model = path.join(root, 'renderer', 'models', 'htdemucs', 'htdemucs_embedded.onnx');
  const want = fs.readFileSync(path.join(root, 'tools', 'fetch-splitter.mjs'), 'utf8').match(/const SHA256 = '([0-9a-f]{64})'/)?.[1];
  if (!want) { console.error('package: tools/fetch-splitter.mjs no longer holds the splitter\'s SHA-256 (const SHA256 = \'...\')'); process.exit(1); }
  const got = fs.existsSync(model) ? crypto.createHash('sha256').update(fs.readFileSync(model)).digest('hex') : null;
  if (got !== want) {
    console.error(`package: the voice splitter's model ${got ? 'is not the one this app was tested with' : 'is not there'} (renderer/models/htdemucs/htdemucs_embedded.onnx). Run: node tools/fetch-splitter.mjs`);
    process.exit(1);
  }
}

// The copyright line the package carries: LegalCopyright in Toaster.exe, NSHumanReadableCopyright in the Mac app. Left
// out, Windows shows Electron's own and the Mac shows none. It is LICENSE's own line, so the two can't disagree.
const copyright = fs.readFileSync(path.join(root, 'LICENSE'), 'utf8').match(/^Copyright .+$/m)?.[0].trim();
if (!copyright) {
  console.error('package: no "Copyright ..." line in LICENSE');
  process.exit(1);
}

if (platform === 'darwin') {
  run('bash', ['helpers/mac/build.sh', 'universal']);
  buildIcon();
}

// The packager's own script, run with this Node: node_modules/.bin/electron-packager is a shell
// script, which Windows can't start without a shell (and through one, cmd mangles the ignores).
const packager = path.join(root, 'node_modules', '@electron', 'packager', 'bin', 'electron-packager.mjs');

// Only what git tracks goes in the package, plus what the build makes (node_modules, the Mac helpers' bin): notes,
// drafts, recordings, test output and other leftovers in a working copy, ignored by git or not, stay out, so a
// package built from a busy checkout holds what a clean one does. A clean checkout, as on GitHub's Macs, adds nothing.
const BUILT = ['node_modules/', 'helpers/mac/bin/', 'build/icon.icns', 'renderer/models/htdemucs/']; // (the splitter's model: tools/fetch-splitter.mjs)
const untracked = spawnSync('git', ['ls-files', '--others', '--directory', '-z'], { cwd: root, encoding: 'utf8' });
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const untrackedIgnores = untracked.status === 0
  ? untracked.stdout.split('\0').filter((p) => p && !BUILT.some((b) => p === b || p.startsWith(b)))
    .map((p) => `--ignore=^/${escape(p.replace(/\/$/, ''))}(/|$)`)
  : [];
const ignore = [
  '--ignore=^/dist',
  '--ignore=^/tools',
  '--ignore=^/\\.claude',
  '--ignore=^/\\.github',
  '--ignore=^/prototype',
  '--ignore=^/docs',
  '--ignore=^/_checks',
  // (only ship the target platform's helpers)
  ...(platform !== 'darwin' ? ['--ignore=^/helpers/mac'] : []),
  ...(platform !== 'linux' ? ['--ignore=^/helpers/linux'] : []),
  ...(platform !== 'win32' ? ['--ignore=^/helpers/.*\\.ps1$'] : []),
  ...untrackedIgnores,
  '--ignore=^/[^/]+\\.html$',
  '--ignore=^/[^/]+\\.md$',
  '--ignore=tasks-vision/wasm/vision_wasm_internal',
  '--ignore=tasks-vision/wasm/vision_wasm_nosimd_internal',
  '--ignore=tasks-vision/.*\\.map$',
  '--ignore=tasks-vision/.*\\.cjs$',
  '--ignore=tasks-vision/vision\\.d\\.ts$',
  // (mp4-muxer: only its ES module is loaded; its other build and the type packages it brings are for editors)
  '--ignore=mp4-muxer/build/mp4-muxer\\.js$',
  '--ignore=mp4-muxer/build/.*\\.d\\.ts$',
  '--ignore=node_modules/@types(/|$)',
  // the voice splitter's runtime: its bundle and its two engines (the graphics card's, the processor's), ~45 MB of its 141; the
  // bundle needs none of the packages it was built from
  '--ignore=onnxruntime-web/(lib|docs|types\\.d\\.ts)(/|$)',
  '--ignore=onnxruntime-web/dist/(?!ort\\.all\\.min\\.mjs$|ort-wasm-simd-threaded\\.(jsep\\.)?(mjs|wasm)$)',
  '--ignore=node_modules/(onnxruntime-common|protobufjs|@protobufjs|long|flatbuffers|guid-typescript|platform)(/|$)',
];

const args = [
  '.', 'Toaster',
  `--platform=${platform}`,
  '--out=dist',
  '--overwrite',
  `--app-copyright=${copyright}`,
  // Don't also pass --asar: this packager treats that as the whole option and then
  // ignores the sub-property. Helpers have to be real files. An asar is not a place
  // you can execute from.
  '--asar.unpackDir=helpers',
  ...ignore,
];

if (platform === 'darwin') {
  args.push('--icon=build/icon.icns', '--extend-info=build/Info.plist', '--app-category=public.app-category.music');
} else if (platform === 'win32') {
  args.push('--icon=build/icon.ico');
} else {
  args.push('--icon=build/icon.png');
}

// Build separate Electron runtimes for smaller automatic updates; keep universal for manual downloads.
const linuxArch = process.argv[3] || (process.platform === 'linux' ? process.arch : 'x64');
for (const arch of platform === 'darwin' ? ['arm64', 'x64', 'universal'] : platform === 'linux' ? [linuxArch] : ['x64']) {
  run(process.execPath, [packager, ...args, `--arch=${arch}`]);
}

// iconutil wants a folder of sizes. Built beside the png, and not shipped on its own:
// the packager takes the .icns.
function buildIcon() {
  const src = path.join(root, 'build', 'icon.png');
  const out = path.join(root, 'build', 'icon.icns');
  if (fs.existsSync(out) && fs.statSync(out).mtimeMs >= fs.statSync(src).mtimeMs) return;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'toaster-icon-'));
  const set = path.join(dir, 'icon.iconset');
  fs.mkdirSync(set);
  // The sizes iconutil accepts. The source is 256px, so the larger ones are scaled up.
  const sizes = [16, 32, 128, 256, 512];
  for (const size of sizes) {
    run('sips', ['-z', String(size), String(size), src, '--out', path.join(set, `icon_${size}x${size}.png`)]);
    run('sips', ['-z', String(size * 2), String(size * 2), src, '--out', path.join(set, `icon_${size}x${size}@2x.png`)]);
  }
  run('iconutil', ['-c', 'icns', set, '-o', out]);
  fs.rmSync(dir, { recursive: true, force: true });
}
