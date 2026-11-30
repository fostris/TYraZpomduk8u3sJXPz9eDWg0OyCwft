// Minimal Chrome DevTools Protocol client for the running AviaClient window.
// The client has to be started with --remote-debugging-port=9222, see
// scripts/launch-debug.cmd.

const PORT = process.env.CDP_PORT || 9222;

export async function connect() {
	const targets = await (
		await fetch(`http://127.0.0.1:${PORT}/json/list`)
	).json();
	const page = targets.find((t) => t.type === 'page');
	if (!page) {
		throw new Error(
			`AviaClient is not running with --remote-debugging-port=${PORT}. ` +
				'Start it with scripts\\launch-debug.cmd first.',
		);
	}

	const ws = new WebSocket(page.webSocketDebuggerUrl);
	const pending = new Map();
	let seq = 0;

	ws.addEventListener('message', (event) => {
		const msg = JSON.parse(event.data);
		const cb = pending.get(msg.id);
		if (!cb) return;
		pending.delete(msg.id);
		cb(msg);
	});

	await new Promise((resolve, reject) => {
		ws.addEventListener('open', resolve, { once: true });
		ws.addEventListener('error', reject, { once: true });
	});

	function send(method, params = {}) {
		return new Promise((resolve) => {
			const id = ++seq;
			pending.set(id, resolve);
			ws.send(JSON.stringify({ id, method, params }));
		});
	}

	return { send, close: () => ws.close(), url: page.url };
}

export async function evaluate(send, expression) {
	const res = await send('Runtime.evaluate', {
		expression,
		returnByValue: true,
		awaitPromise: true,
		userGesture: true,
	});
	if (res.result?.exceptionDetails) {
		throw new Error(
			JSON.stringify(res.result.exceptionDetails).slice(0, 500),
		);
	}
	return res.result?.result?.value;
}
