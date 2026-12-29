(() => {
	// server.html and Vite's generated document put the workspace module after the observer.
	const entrySelector = '#terminay-entry-observer ~ script[type="module"][src]';
	const timer = window.setTimeout(() => {
		const progress = document.getElementById('terminay-entry-progress');
		if (progress) progress.textContent = 'Still loading the workspace…';
	}, 10_000);

	window.addEventListener('load', settleEntry, true);
	window.addEventListener('error', settleEntry, true);

	function settleEntry(event) {
		if (
			!(event.target instanceof HTMLScriptElement) ||
			event.target !== document.querySelector(entrySelector)
		)
			return;

		window.clearTimeout(timer);
		window.removeEventListener('load', settleEntry, true);
		window.removeEventListener('error', settleEntry, true);
		const progress = document.getElementById('terminay-entry-progress');
		if (progress) progress.textContent = '';
		if (event.type !== 'error') return;

		if (document.readyState === 'loading') {
			document.addEventListener('DOMContentLoaded', showRecovery, {
				once: true,
			});
		} else {
			showRecovery();
		}
	}

	function showRecovery() {
		const dots = document.getElementById('terminay-entry-dots');
		const alert = document.getElementById('terminay-entry-error');
		const copy = document.getElementById('terminay-entry-error-copy');
		const reload = document.getElementById('terminay-entry-reload');
		dots.closest('main').dataset.entryFailed = '';
		dots.remove();
		alert.append(copy.content.cloneNode(true));
		reload.addEventListener('click', () => window.location.reload());
		reload.hidden = false;
	}
})();
