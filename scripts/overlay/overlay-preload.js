/* AVIA_OVERLAY_PATCH: preload for the participant overlay window. */
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("overlayApi", {
	onState(callback) {
		if (typeof callback !== "function") return;
		ipcRenderer.on("avia-overlay:state", (_event, payload) => {
			try {
				callback(payload);
			} catch (error) {
				console.error("overlay:", error);
			}
		});
	},
});
