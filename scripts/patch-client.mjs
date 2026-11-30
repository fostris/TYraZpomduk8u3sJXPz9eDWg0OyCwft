// Localises and adapts the packaged AviaClient (Stoat Desktop fork) for this
// deployment. Run it after `pnpm package` (CI) or against an extracted client:
//
//   node scripts/patch-client.mjs                 # repo root (extracted client)
//   node scripts/patch-client.mjs --app out/AviaClient-win32-x64
//   node scripts/patch-client.mjs --check         # verify only, writes nothing
//   node scripts/patch-client.mjs --force         # re-apply even if up to date
//
// What it does:
//   * rewrites the exact UI strings listed in scripts/l10n-ru.json to Russian
//     inside resources/app.asar;
//   * installs our Russian whatsnewbackend.json (scripts/data/...);
//   * points the in-app update check and account switching at our repository
//     and server instead of upstream;
//   * installs the voice-channel overlay: a small controller appended to the
//     main process, a `native.overlayPush` bridge in the preload, and the
//     overlay page with its own preload (scripts/overlay/);
//   * drops the per-file asar integrity blocks of changed files and disables
//     the EnableEmbeddedAsarIntegrityValidation fuse in the executable, which
//     is required for a repacked asar to start at all.
//
// The patch is idempotent: a marker file inside the asar records the hash of
// scripts/l10n-ru.json. Re-running with an unchanged map is a no-op; running
// after the map changed applies only the entries that are still unpatched.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAP_FILE = path.join(ROOT, 'scripts', 'l10n-ru.json');
const WHATSNEW_FILE = path.join(ROOT, 'scripts', 'data', 'whatsnewbackend.ru.json');

const MARKER = '.vite/build/l10n-ru.json';
const WHATSNEW = '.vite/build/whatsnewbackend.json';

const MAIN = '.vite/build/main.js';
const PRELOAD = '.vite/build/preload.js';
const OVERLAY_HTML = '.vite/build/overlay.html';
const OVERLAY_PRELOAD = '.vite/build/overlay-preload.js';
const OVERLAY_DIR = path.join(ROOT, 'scripts', 'overlay');
const OVERLAY_MARKER = 'AVIA_OVERLAY_PATCH';
const PRELOAD_ANCHOR = 'isWayland:()=>e.ipcRenderer.invoke("getIsWayland")});';
const PRELOAD_WITH =
	'isWayland:()=>e.ipcRenderer.invoke("getIsWayland"),overlayPush:n=>e.ipcRenderer.send("avia-overlay:state",n)});';
const FUSE_SENTINEL = Buffer.from('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX', 'ascii');
const FUSE_ASAR_INTEGRITY = 4;

function usage() {
	console.log(`usage: node scripts/patch-client.mjs [options]

  --app <dir>    extracted client folder (default: repository root)
  --asar <file>  app.asar to patch (default: <app>/resources/app.asar)
  --exe <file>   executable whose asar-integrity fuse is disabled
                 (default: <app>/aviaclient-desktop.exe)
  --check        verify an already patched package, write nothing
  --force        re-apply the map even when the marker matches
  --no-fuse      do not touch the executable (testing only)
  --help         show this help`);
}

function parseArgs(argv) {
	const args = { app: ROOT };
	for (let i = 0; i < argv.length; i += 1) {
		const arg = argv[i];
		if (arg === '--app') args.app = path.resolve(argv[++i]);
		else if (arg === '--asar') args.asar = path.resolve(argv[++i]);
		else if (arg === '--exe') args.exe = path.resolve(argv[++i]);
		else if (arg === '--check') args.check = true;
		else if (arg === '--force') args.force = true;
		else if (arg === '--no-fuse') args.noFuse = true;
		else if (arg === '--help' || arg === '-h') {
			usage();
			process.exit(0);
		} else {
			throw new Error(`unknown argument: ${arg}`);
		}
	}
	return args;
}

function loadMap() {
	const raw = fs.readFileSync(MAP_FILE, 'utf8');
	const map = JSON.parse(raw);
	if (!map.version || !map.files) throw new Error(`${MAP_FILE}: missing version/files`);
	const hash = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
	return { map, hash };
}

function readAsar(file) {
	const buf = fs.readFileSync(file);
	if (buf.length < 16) throw new Error(`${file}: not an asar archive`);

	const headerPickleSize = buf.readUInt32LE(4);
	const jsonLen = buf.readUInt32LE(12);
	if (headerPickleSize <= 0 || jsonLen <= 0 || 16 + jsonLen > buf.length) {
		throw new Error(`${file}: malformed asar header`);
	}

	let header;
	try {
		header = JSON.parse(buf.subarray(16, 16 + jsonLen).toString('utf8'));
	} catch (error) {
		throw new Error(`${file}: cannot parse asar header: ${error.message}`);
	}

	const dataStart = 8 + headerPickleSize;
	const files = new Map();

	function walk(node, rel) {
		for (const [name, entry] of Object.entries(node.files || {})) {
			const entryPath = rel ? `${rel}/${name}` : name;
			if (entry.files) {
				walk(entry, entryPath);
				continue;
			}
			const offset = Number(entry.offset);
			const size = Number(entry.size);
			if (!Number.isFinite(offset) || !Number.isFinite(size)) {
				throw new Error(`${file}: bad offset/size for ${entryPath}`);
			}
			files.set(entryPath, buf.subarray(dataStart + offset, dataStart + offset + size));
		}
	}

	walk(header, '');
	return { header, files };
}

function findEntry(header, rel) {
	const parts = rel.split('/');
	let node = header;
	for (const part of parts.slice(0, -1)) node = node.files && node.files[part];
	return node && node.files ? node.files[parts[parts.length - 1]] : null;
}

function ensureEntry(header, rel) {
	const parts = rel.split('/');
	let node = header;
	for (const part of parts.slice(0, -1)) {
		node.files[part] = node.files[part] || { files: {} };
		node = node.files[part];
	}
	const name = parts[parts.length - 1];
	node.files[name] = node.files[name] || {};
	return node.files[name];
}

function packAsar(header, files) {
	let offset = 0;
	const chunks = [];

	function walk(node, rel) {
		for (const [name, entry] of Object.entries(node.files || {})) {
			const entryPath = rel ? `${rel}/${name}` : name;
			if (entry.files) {
				walk(entry, entryPath);
				continue;
			}
			const data = files.get(entryPath);
			if (!data) throw new Error(`no data for asar entry ${entryPath}`);
			entry.size = data.length;
			entry.offset = String(offset);
			offset += data.length;
			chunks.push(data);
		}
	}

	walk(header, '');

	const json = Buffer.from(JSON.stringify(header), 'utf8');
	const padded = Math.ceil((12 + json.length) / 4) * 4 - 12;
	const pickle = Buffer.alloc(8 + padded);
	pickle.writeUInt32LE(padded + 4, 0);
	pickle.writeUInt32LE(json.length, 4);
	json.copy(pickle, 8);

	const prefix = Buffer.alloc(8);
	prefix.writeUInt32LE(4, 0);
	prefix.writeUInt32LE(pickle.length, 4);

	return Buffer.concat([prefix, pickle, ...chunks]);
}

function applyMap(files, map) {
	const problems = [];
	const changed = new Set();
	let replaced = 0;

	for (const [rel, pairs] of Object.entries(map.files)) {
		const original = files.get(rel);
		if (!original) {
			problems.push(`missing file in asar: ${rel}`);
			continue;
		}

		let text = original.toString('utf8');
		const before = text;

		for (const [from, to] of pairs) {
			const hits = from ? text.split(from).length - 1 : 0;
			if (hits === 0) {
				if (!to || text.includes(to)) continue; // already patched
				problems.push(`${rel}: text not found: ${JSON.stringify(from)}`);
				continue;
			}
			text = text.split(from).join(to);
			replaced += hits;
		}

		if (text !== before) {
			files.set(rel, Buffer.from(text, 'utf8'));
			changed.add(rel);
		}
	}

	for (const rel of changed) {
		if (!rel.endsWith('.js')) continue;
		try {
			new Function(files.get(rel).toString('utf8'));
		} catch (error) {
			problems.push(`${rel}: syntax check failed: ${error.message}`);
		}
	}

	return { problems, changed, replaced };
}

function installWhatsnew(files) {
	const raw = fs.readFileSync(WHATSNEW_FILE, 'utf8');
	JSON.parse(raw);
	const data = Buffer.from(raw, 'utf8');
	const current = files.get(WHATSNEW);
	if (current && current.equals(data)) return false;
	files.set(WHATSNEW, data);
	return true;
}

function disableAsarIntegrity(header, rels) {
	let removed = 0;
	for (const rel of rels) {
		const entry = findEntry(header, rel);
		if (entry && entry.integrity) {
			delete entry.integrity;
			removed += 1;
		}
	}
	return removed;
}

function flipFuse(exePath) {
	if (!fs.existsSync(exePath)) {
		console.warn(`warning: ${exePath} not found, asar integrity fuse not changed`);
		return false;
	}

	const buf = fs.readFileSync(exePath);
	const at = buf.indexOf(FUSE_SENTINEL);
	if (at < 0) throw new Error(`${exePath}: Electron fuse sentinel not found`);

	const count = buf[at + FUSE_SENTINEL.length + 1];
	if (count <= FUSE_ASAR_INTEGRITY) {
		throw new Error(`${exePath}: fuse table has ${count} entries, index ${FUSE_ASAR_INTEGRITY} missing`);
	}

	const fuseAt = at + FUSE_SENTINEL.length + 2 + FUSE_ASAR_INTEGRITY;
	const value = buf[fuseAt];
	if (value === 0x30) {
		console.log('asar integrity fuse: already disabled');
		return false;
	}
	if (value !== 0x31) {
		throw new Error(`${exePath}: unexpected fuse byte 0x${value.toString(16)} at ${fuseAt}`);
	}

	buf[fuseAt] = 0x30;
	fs.writeFileSync(exePath, buf);
	console.log('asar integrity fuse: disabled');
	return true;
}

function installOverlay(files, changed) {
	const problems = [];

	const mainData = files.get(MAIN);
	if (!mainData) throw new Error(`${MAIN}: not found in asar`);
	let main = mainData.toString('utf8');
	if (!main.includes(OVERLAY_MARKER)) {
		const controller = fs.readFileSync(path.join(OVERLAY_DIR, 'main-append.js'), 'utf8');
		main += `\n/* ${OVERLAY_MARKER} */\n${controller}`;
		files.set(MAIN, Buffer.from(main, 'utf8'));
		changed.add(MAIN);
	}

	const preloadData = files.get(PRELOAD);
	if (!preloadData) throw new Error(`${PRELOAD}: not found in asar`);
	let preload = preloadData.toString('utf8');
	if (!preload.includes('overlayPush')) {
		if (!preload.includes(PRELOAD_ANCHOR)) {
			problems.push(`${PRELOAD}: overlay bridge anchor not found`);
		} else {
			preload = preload.replace(PRELOAD_ANCHOR, PRELOAD_WITH);
			files.set(PRELOAD, Buffer.from(preload, 'utf8'));
			changed.add(PRELOAD);
		}
	}

	for (const [rel, file] of [
		[OVERLAY_HTML, 'overlay.html'],
		[OVERLAY_PRELOAD, 'overlay-preload.js'],
	]) {
		const data = fs.readFileSync(path.join(OVERLAY_DIR, file));
		const current = files.get(rel);
		if (!current || !current.equals(data)) {
			files.set(rel, data);
			changed.add(rel);
		}
	}

	for (const rel of changed) {
		if (!rel.endsWith('.js')) continue;
		try {
			new Function(files.get(rel).toString('utf8'));
		} catch (error) {
			problems.push(`${rel}: syntax check failed: ${error.message}`);
		}
	}

	return problems;
}

function verify(file, map, hash) {
	const { header, files } = readAsar(file);
	const problems = [];

	for (const [rel, pairs] of Object.entries(map.files)) {
		const data = files.get(rel);
		if (!data) {
			problems.push(`missing file in asar: ${rel}`);
			continue;
		}
		const text = data.toString('utf8');
		for (const [from, to] of pairs) {
			if (to && !text.includes(to)) {
				problems.push(`${rel}: replacement missing: ${JSON.stringify(to)}`);
			}
			if (from && text.includes(from)) {
				problems.push(`${rel}: original text still present: ${JSON.stringify(from)}`);
			}
		}
	}

	const markerData = files.get(MARKER);
	if (!markerData) {
		problems.push(`${MARKER}: marker missing`);
	} else {
		try {
			const marker = JSON.parse(markerData.toString('utf8'));
			if (marker.patchHash !== hash) {
				problems.push(`${MARKER}: patch hash ${marker.patchHash} != ${hash}`);
			}
		} catch (error) {
			problems.push(`${MARKER}: ${error.message}`);
		}
	}

	const whatsnew = files.get(WHATSNEW);
	if (!whatsnew) problems.push(`${WHATSNEW}: missing`);
	else {
		try {
			JSON.parse(whatsnew.toString('utf8'));
		} catch (error) {
			problems.push(`${WHATSNEW}: ${error.message}`);
		}
	}

	const main = files.get(MAIN);
	if (!main) problems.push(`${MAIN}: missing`);
	else if (!main.toString('utf8').includes(OVERLAY_MARKER)) {
		problems.push(`${MAIN}: overlay controller missing`);
	}

	const preload = files.get(PRELOAD);
	if (!preload) problems.push(`${PRELOAD}: missing`);
	else if (!preload.toString('utf8').includes('avia-overlay:state')) {
		problems.push(`${PRELOAD}: overlay bridge missing`);
	}

	for (const rel of [OVERLAY_HTML, OVERLAY_PRELOAD]) {
		if (!files.get(rel)) problems.push(`${rel}: missing`);
	}

	if (problems.length) {
		console.error('verification failed:');
		for (const problem of problems) console.error(`  - ${problem}`);
		process.exitCode = 1;
		return false;
	}

	console.log(`verified: ${Object.keys(map.files).length + 6} patched entries, marker ${hash}`);
	return true;
}

function main() {
	const args = parseArgs(process.argv.slice(2));
	const asarPath = args.asar || path.join(args.app, 'resources', 'app.asar');
	const exePath = args.exe || path.join(args.app, 'aviaclient-desktop.exe');
	const { map, hash } = loadMap();

	if (!fs.existsSync(asarPath)) {
		throw new Error(`${asarPath}: not found (run pnpm package first, or pass --app/--asar)`);
	}

	const { header, files } = readAsar(asarPath);
	const markerData = files.get(MARKER);
	let marker = null;
	if (markerData) {
		try {
			marker = JSON.parse(markerData.toString('utf8'));
		} catch {
			marker = null;
		}
	}

	if (args.check) {
		verify(asarPath, map, hash);
		return;
	}

	const upToDate = marker && marker.patchHash === hash && !args.force;
	const changed = new Set();
	let replaced = 0;
	let integrityRemoved = 0;

	if (upToDate) {
		console.log(`already localised: ${map.version} (${hash}), checking the overlay`);
	} else {
		const result = applyMap(files, map);

		if (result.problems.length) {
			console.error('cannot patch:');
			for (const problem of result.problems) console.error(`  - ${problem}`);
			process.exitCode = 1;
			return;
		}

		for (const rel of result.changed) changed.add(rel);
		replaced = result.replaced;

		if (installWhatsnew(files)) changed.add(WHATSNEW);
	}

	const overlayProblems = installOverlay(files, changed);
	if (overlayProblems.length) {
		console.error('cannot install the overlay:');
		for (const problem of overlayProblems) console.error(`  - ${problem}`);
		process.exitCode = 1;
		return;
	}

	if (!upToDate || changed.size) {
		if (!upToDate) {
			ensureEntry(header, MARKER);
			files.set(
				MARKER,
				Buffer.from(
					`${JSON.stringify(
						{
							patch: 'l10n-ru',
							version: map.version,
							patchHash: hash,
							files: [...changed].sort(),
							generated: new Date().toISOString(),
						},
						null,
						1,
					)}\n`,
					'utf8',
				),
			);
			changed.add(MARKER);
		}

		for (const rel of changed) ensureEntry(header, rel);
		integrityRemoved = disableAsarIntegrity(header, changed);

		if (changed.size) {
			const tmp = `${asarPath}.tmp`;
			fs.writeFileSync(tmp, packAsar(header, files));
			fs.renameSync(tmp, asarPath);
			console.log(
				`patched ${asarPath}: ${changed.size} file(s), ${replaced} replacement(s), ${integrityRemoved} integrity block(s) removed`,
			);
		}
	} else {
		console.log('overlay already installed, nothing to do');
	}

	if (!args.noFuse) flipFuse(exePath);
	verify(asarPath, map, hash);
}

try {
	main();
} catch (error) {
	console.error(`error: ${error.message}`);
	process.exitCode = 1;
}
