// A minimal stand-in for the Electron main-process API, enough to bind a
// server UI window in Node. Sessions model Electron's permission rule: with no
// handler set, every permission is granted.
import { EventEmitter } from 'node:events';

export class FakeSession extends EventEmitter {
	permissionCheckHandler = null;
	permissionRequestHandler = null;
	setPermissionCheckHandler(handler) {
		this.permissionCheckHandler = handler;
	}
	setPermissionRequestHandler(handler) {
		this.permissionRequestHandler = handler;
	}
	/** What Electron would answer a permission check from `webContents`. */
	checkPermission(webContents, permission, details = {}) {
		if (this.permissionCheckHandler === null) return true;
		return this.permissionCheckHandler(webContents, permission, '', details);
	}
	/** What Electron would answer a permission request from `webContents`. */
	requestPermission(webContents, permission, details = {}) {
		if (this.permissionRequestHandler === null) return true;
		let allowed;
		this.permissionRequestHandler(
			webContents,
			permission,
			(value) => {
				allowed = value;
			},
			details,
		);
		return allowed;
	}
}

let nextWebContentsId = 1;

export class FakeWebContents extends EventEmitter {
	constructor(session) {
		super();
		this.id = nextWebContentsId++;
		this.session = session;
	}
	setWindowOpenHandler() {}
	getURL() {
		return 'http://127.0.0.1:4100/';
	}
}

export class BrowserWindow extends EventEmitter {
	static #byContents = new Map();
	static fromWebContents(webContents) {
		return BrowserWindow.#byContents.get(webContents) ?? null;
	}
	constructor(options = {}) {
		super();
		this.webContents = new FakeWebContents(
			options.session ?? new FakeSession(),
		);
		BrowserWindow.#byContents.set(this.webContents, this);
		this.destroyed = false;
	}
	isDestroyed() {
		return this.destroyed;
	}
	isVisible() {
		return true;
	}
	isMinimized() {
		return false;
	}
	isFocused() {
		return true;
	}
	close() {
		this.destroyed = true;
		this.webContents.emit('destroyed');
		this.emit('closed');
	}
}

export const app = { getPath: () => '/tmp' };
export const dialog = { showSaveDialog: async () => ({ canceled: true }) };
export const shell = {
	showItemInFolder: () => {},
	openPath: async () => '',
};
export const ipcMain = {
	handle() {},
	on() {},
	removeHandler() {},
};
