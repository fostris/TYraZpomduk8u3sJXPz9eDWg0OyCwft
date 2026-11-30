// Exports the AviaClient customisation (QuickCSS, themes, plugins, panel
// positions) from the running client into this repository.
//
//   node scripts/export.mjs
//
// The client must be running with --remote-debugging-port=9222.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { connect, evaluate } from './cdp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AVIA = path.join(ROOT, 'avia');

function writeIfChanged(file, text) {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) return false;
	fs.writeFileSync(file, text, 'utf8');
	return true;
}

function slug(text) {
	return (
		String(text || '')
			.toLowerCase()
			.normalize('NFKD')
			.replace(/['’`]/g, '')
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '') || 'item'
	);
}

function uniqueSlug(base, used) {
	let name = base;
	for (let n = 2; used.has(name); n += 1) name = `${base}-${n}`;
	used.add(name);
	return name;
}

function themeName(css) {
	const m = /@name\s+([^\r\n*]+)/.exec(css || '');
	return (m ? m[1] : '').trim();
}

function prune(dir, keep) {
	if (!fs.existsSync(dir)) return;
	for (const entry of fs.readdirSync(dir)) {
		if (!keep.has(entry)) fs.rmSync(path.join(dir, entry), { force: true });
	}
}

const { send, close, url } = await connect();
const raw = await evaluate(
	send,
	`JSON.stringify({
		quickcss: localStorage.getItem('avia_quickcss'),
		themes: localStorage.getItem('avia_themes'),
		local: localStorage.getItem('avia_local_plugins'),
		remote: localStorage.getItem('avia_plugins'),
		panel: localStorage.getItem('avia_panel_positions'),
	})`,
);
close();

const data = JSON.parse(raw || '{}');
const changed = [];

// QuickCSS
const quickcss = data.quickcss == null ? '' : data.quickcss;
if (writeIfChanged(path.join(AVIA, 'quickcss.css'), quickcss)) changed.push('avia/quickcss.css');

// Avia themes, one CSS file per theme so they diff nicely.
const themes = JSON.parse(data.themes || '[]');
const themeManifest = [];
const themeFiles = new Set();
const usedThemes = new Set();
for (const theme of themes) {
	const name = themeName(theme.css) || theme.id;
	const file = `themes/${uniqueSlug(slug(name), usedThemes)}.css`;
	themeFiles.add(path.basename(file));
	writeIfChanged(path.join(AVIA, file), theme.css || '');
	themeManifest.push({ id: theme.id, name, enabled: theme.enabled !== false, file });
}
prune(path.join(AVIA, 'themes'), themeFiles);
if (
	writeIfChanged(
		path.join(AVIA, 'themes.json'),
		JSON.stringify({ themes: themeManifest }, null, '\t') + '\n',
	)
) changed.push('avia/themes.json');

// Avia plugins: the local copies keep the code, the remote list keeps sources.
const local = JSON.parse(data.local || '[]');
const remote = JSON.parse(data.remote || '[]');
const localManifest = [];
const pluginFiles = new Set();
const usedPlugins = new Set();
for (const plugin of local) {
	const file = `plugins/${uniqueSlug(slug(plugin.name), usedPlugins)}.js`;
	pluginFiles.add(path.basename(file));
	writeIfChanged(path.join(AVIA, file), plugin.code || '');
	localManifest.push({
		id: plugin.id,
		name: plugin.name,
		enabled: plugin.enabled !== false,
		file,
	});
}
prune(path.join(AVIA, 'plugins'), pluginFiles);
if (
	writeIfChanged(
		path.join(AVIA, 'plugins.json'),
		JSON.stringify(
			{ remote, local: localManifest },
			null,
			'\t',
		) + '\n',
	)
) changed.push('avia/plugins.json');

// Floating panel positions.
const panel = JSON.parse(data.panel || '{}');
if (
	writeIfChanged(
		path.join(AVIA, 'panel-positions.json'),
		JSON.stringify(panel, null, '\t') + '\n',
	)
) changed.push('avia/panel-positions.json');

console.log(`exported from ${url}`);
console.log(`  themes: ${themeManifest.length}, plugins: ${localManifest.length}`);
console.log(
	changed.length ? `updated: ${changed.join(', ')}` : 'no changes',
);
