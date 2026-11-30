// Restores the AviaClient customisation from this repository into the running
// client, then reloads it so QuickCSS, themes and plugins take effect.
//
//   node scripts/apply.mjs
//
// The client must be running with --remote-debugging-port=9222.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { connect, evaluate } from './cdp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AVIA = path.join(ROOT, 'avia');

function read(file, fallback) {
	const full = path.join(AVIA, file);
	return fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : fallback;
}

function readJson(file, fallback) {
	try {
		return JSON.parse(read(file, ''));
	} catch {
		return fallback;
	}
}

const themesManifest = readJson('themes.json', { themes: [] });
const pluginsManifest = readJson('plugins.json', { remote: [], local: [] });

const payload = {
	avia_quickcss: read('quickcss.css', ''),
	avia_themes: JSON.stringify(
		(themesManifest.themes || []).map((theme) => ({
			id: theme.id,
			enabled: theme.enabled !== false,
			css: read(theme.file, ''),
		})),
	),
	avia_local_plugins: JSON.stringify(
		(pluginsManifest.local || []).map((plugin) => ({
			id: plugin.id,
			name: plugin.name,
			enabled: plugin.enabled !== false,
			code: read(plugin.file, ''),
		})),
	),
	avia_plugins: JSON.stringify(pluginsManifest.remote || []),
	avia_panel_positions: JSON.stringify(readJson('panel-positions.json', {})),
};

const { send, close } = await connect();
const keys = await evaluate(
	send,
	`(() => {
		const payload = ${JSON.stringify(payload)};
		for (const [key, value] of Object.entries(payload)) {
			if (value == null) localStorage.removeItem(key);
			else localStorage.setItem(key, value);
		}
		return Object.keys(payload);
	})()`,
);
await send('Page.reload', { ignoreCache: true });
close();

console.log(`restored: ${keys.join(', ')}`);
console.log('the client is reloading; fully restart it to pick up config.json');
