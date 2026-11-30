/* AVIA_OVERLAY_PATCH: participant overlay window.
 *
 * Appended to .vite/build/main.js by scripts/patch-client.mjs. It owns a small
 * frameless, transparent, always-on-top window that shows the roster of the
 * voice channel you are in. The roster arrives from the renderer over the
 * `avia-overlay:state` channel (see web/overlay-client.js in the server repo);
 * nothing is fetched or authenticated here.
 *
 * The window is independent of the main window: hiding AviaClient to the tray
 * keeps the overlay on screen. It ignores mouse input and never takes focus.
 */
(() => {
	const { app, BrowserWindow, Menu, ipcMain, screen } = require("electron");
	const fs = require("node:fs");
	const path = require("node:path");

	const STATE = "avia-overlay:state";
	const WIDTH = 240;
	const ROW = 48;
	const GAP = 6;
	const PAD = 10;
	const EDGE = 20;
	const MAX_ROWS = 12;

	let overlay = null;
	let creating = false;
	let quitting = false;
	let mainHooked = false;
	let enabled = true;
	let pending = null;
	let wantVisible = false;
	let lastPayload = null;

	const settingsFile = () => path.join(app.getPath("userData"), "overlay.json");

	try {
		const saved = JSON.parse(fs.readFileSync(settingsFile(), "utf8"));
		if (saved && saved.enabled === false) enabled = false;
	} catch (error) {}

	function persist() {
		try {
			const file = settingsFile();
			fs.mkdirSync(path.dirname(file), { recursive: true });
			fs.writeFileSync(file, JSON.stringify({ enabled }));
		} catch (error) {}
	}

	function destroyOverlay() {
		wantVisible = false;
		pending = null;
		if (overlay && !overlay.isDestroyed()) overlay.destroy();
		overlay = null;
	}

	function ensureWindow() {
		if (overlay && !overlay.isDestroyed()) return overlay;

		creating = true;
		const win = new BrowserWindow({
			width: WIDTH,
			height: ROW * 2,
			show: false,
			frame: false,
			transparent: true,
			backgroundColor: "#00000000",
			resizable: false,
			movable: false,
			minimizable: false,
			maximizable: false,
			fullscreenable: false,
			skipTaskbar: true,
			alwaysOnTop: true,
			focusable: false,
			hasShadow: false,
			roundedCorners: false,
			webPreferences: {
				preload: path.join(__dirname, "overlay-preload.js"),
				contextIsolation: true,
				nodeIntegration: false,
				sandbox: true,
				spellcheck: false,
				devTools: false,
				backgroundThrottling: false,
			},
		});
		creating = false;
		overlay = win;

		win.__aviaOverlay = true;
		win.setMenu(null);
		win.setAlwaysOnTop(true, "screen-saver");
		win.setIgnoreMouseEvents(true, { forward: true });
		if (process.platform === "darwin") {
			try {
				win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
			} catch (error) {}
		}

		win.webContents.on("did-finish-load", () => {
			if (pending) {
				win.webContents.send(STATE, pending);
				pending = null;
			}
			if (wantVisible && !win.isVisible()) win.showInactive();
		});
		win.on("closed", () => {
			if (overlay === win) overlay = null;
		});
		win.loadFile(path.join(__dirname, "overlay.html"));
		return win;
	}

	function hide() {
		wantVisible = false;
		if (overlay && !overlay.isDestroyed()) overlay.hide();
	}

	function place(win, rows) {
		const area = screen.getPrimaryDisplay().workArea;
		const height = PAD * 2 + rows * ROW + Math.max(0, rows - 1) * GAP;
		win.setBounds({
			x: area.x + EDGE,
			y: area.y + Math.round((area.height - height) / 2),
			width: WIDTH,
			height,
		});
	}

	function apply(payload) {
		if (quitting) return;
		lastPayload = payload || null;

		const users = lastPayload && Array.isArray(lastPayload.users) ? lastPayload.users : [];
		if (!enabled || users.length === 0) {
			hide();
			return;
		}

		const win = ensureWindow();
		const area = screen.getPrimaryDisplay().workArea;
		const cap = Math.max(
			1,
			Math.min(MAX_ROWS, Math.floor((area.height - 40 - PAD * 2 + GAP) / (ROW + GAP))),
		);

		let shown = users;
		let extra = 0;
		if (users.length > cap) {
			shown = users.slice(0, Math.max(1, cap - 1));
			extra = users.length - shown.length;
		}

		place(win, shown.length + (extra > 0 ? 1 : 0));

		const data = { users: shown, extra };
		wantVisible = true;
		if (win.webContents.isLoading()) {
			pending = data;
			return;
		}
		win.webContents.send(STATE, data);
		if (!win.isVisible()) win.showInactive();
	}

	ipcMain.on(STATE, (event, payload) => {
		if (overlay && event.sender === overlay.webContents) return;
		apply(payload);
	});

	// The tray menu is rebuilt every time the window is shown or hidden, so the
	// item is added by wrapping buildFromTemplate instead of by name-patching
	// the menu template inside the bundled main.js.
	try {
		const build = Menu.buildFromTemplate.bind(Menu);
		Menu.buildFromTemplate = function (template) {
			try {
				if (
					Array.isArray(template) &&
					template.some(
						(item) => item && /^(Версии|Versions)$/.test(String(item.label || "")),
					)
				) {
					const item = {
						label: "Оверлей участников",
						type: "checkbox",
						checked: enabled,
						click: (menuItem) => {
							enabled = menuItem.checked !== false;
							persist();
							if (enabled) apply(lastPayload);
							else hide();
						},
					};
					const about = template.findIndex(
						(entry) => entry && /^(О программе|About)$/.test(String(entry.label || "")),
					);
					if (about >= 0) template.splice(about + 1, 0, item);
					else template.splice(Math.max(0, template.length - 3), 0, item);
				}
			} catch (error) {}
			return build(template);
		};
	} catch (error) {
		console.warn("overlay: tray menu hook failed", error);
	}

	// Only the first window the app creates is the main one; when it closes the
	// overlay must go too, otherwise the app would never quit on Windows.
	app.on("browser-window-created", (_event, win) => {
		if (creating || mainHooked) return;
		mainHooked = true;
		win.on("closed", () => {
			destroyOverlay();
		});
	});

	app.on("before-quit", () => {
		quitting = true;
		destroyOverlay();
	});
})();
