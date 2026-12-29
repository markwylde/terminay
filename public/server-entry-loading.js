(() => {
	// server.html and Vite's generated document put the workspace module after the observer.
	const entrySelector = '#terminay-entry-observer ~ script[type="module"][src]';
	let progressObserver;
	const timer = window.setTimeout(() => {
		if (publishProgress() || document.readyState !== 'loading') return;

		// The observer runs in the head, before the status element is parsed.
		progressObserver = new MutationObserver(publishProgress);
		progressObserver.observe(document.documentElement, {
			childList: true,
			subtree: true,
		});
		document.addEventListener('readystatechange', finishProgressLookup, {
			once: true,
		});
	}, 10_000);

	// Listen on the document so a script's load event reaches the observer.
	document.addEventListener('load', settleEntry, true);
	document.addEventListener('error', settleEntry, true);

	function publishProgress() {
		const status = document.getElementById('terminay-entry-progress');
		if (!status) return false;

		stopProgressLookup();
		status.textContent = 'Still loading the workspace…';
		return true;
	}

	function finishProgressLookup() {
		if (!publishProgress()) stopProgressLookup();
	}

	function stopProgressLookup() {
		progressObserver?.disconnect();
		progressObserver = undefined;
		document.removeEventListener('readystatechange', finishProgressLookup);
	}

	function settleEntry(event) {
		if (
			!(event.target instanceof HTMLScriptElement) ||
			event.target !== document.querySelector(entrySelector)
		)
			return;

		window.clearTimeout(timer);
		stopProgressLookup();
		document.removeEventListener('load', settleEntry, true);
		document.removeEventListener('error', settleEntry, true);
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
