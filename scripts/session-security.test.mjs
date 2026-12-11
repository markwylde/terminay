import assert from 'node:assert/strict'
import test from 'node:test'

import {
  secureSession,
  secureSessionPermissions,
  trustedAudioCapturePolicy,
} from '../electron/sessionSecurity.ts'

test('shared session security is installed once and remains deny-by-default', () => {
  const listeners = []
  const trustedContents = {}
  let checks = 0
  let requests = 0
  const allowPermission = (webContents, permission, details) =>
    webContents === trustedContents &&
    permission === 'media' &&
    (details.mediaType === 'audio' || details.mediaTypes?.every((type) => type === 'audio') === true)
  const session = {
    setPermissionCheckHandler(handler) {
      checks += 1
      assert.equal(handler({}, 'camera', '', {}), false)
      assert.equal(handler(trustedContents, 'media', '', { mediaType: 'audio' }), true)
      assert.equal(handler(trustedContents, 'media', '', { mediaType: 'video' }), false)
    },
    setPermissionRequestHandler(handler) {
      requests += 1
      let allowed = true
      handler({}, 'camera', (value) => { allowed = value }, {})
      assert.equal(allowed, false)
      handler(trustedContents, 'media', (value) => { allowed = value }, { mediaTypes: ['audio'] })
      assert.equal(allowed, true)
      handler(trustedContents, 'media', (value) => { allowed = value }, { mediaTypes: ['audio', 'video'] })
      assert.equal(allowed, false)
    },
    on(event, listener) {
      assert.equal(event, 'will-download')
      listeners.push(listener)
    },
  }

  secureSession(session, allowPermission)
  secureSession(session, allowPermission)
  assert.equal(checks, 1)
  assert.equal(requests, 1)
  assert.equal(listeners.length, 1)

  let prevented = false
  let cancelled = false
  listeners[0](
    { preventDefault: () => { prevented = true } },
    { cancel: () => { cancelled = true } },
  )
  assert.equal(prevented, true)
  assert.equal(cancelled, true)
})

function recordingSession() {
  const session = {
    check: null,
    request: null,
    downloads: 0,
    setPermissionCheckHandler(handler) { session.check = handler },
    setPermissionRequestHandler(handler) { session.request = handler },
    on() { session.downloads += 1 },
  }
  return session
}

function requested(session, webContents, permission, details) {
  let allowed
  session.request(webContents, permission, (value) => { allowed = value }, details)
  return allowed
}

test('secureSessionPermissions installs deny-all once and no download listener', () => {
  const session = recordingSession()
  secureSessionPermissions(session)
  assert.equal(session.downloads, 0)
  const installed = session.check
  assert.equal(installed({}, 'clipboard-read', '', {}), false)
  assert.equal(requested(session, {}, 'media', { isMainFrame: true, mediaTypes: ['audio'] }), false)

  // The first owner wins: a later, looser policy never replaces it, while
  // secureSession still adds its download guard.
  secureSession(session, () => true)
  assert.equal(session.check, installed)
  assert.equal(requested(session, {}, 'geolocation', {}), false)
  assert.equal(session.downloads, 1)
})

test('trustedAudioCapturePolicy allows only a trusted main frame capturing audio alone', () => {
  const trusted = {}
  const policy = trustedAudioCapturePolicy(
    (webContents) => webContents === trusted,
    () => 'http://127.0.0.1:4100/workspace?view=1',
  )
  const main = { isMainFrame: true, securityOrigin: 'http://127.0.0.1:4100' }

  assert.equal(policy(trusted, 'media', { ...main, mediaType: 'audio' }), true)
  assert.equal(policy(trusted, 'media', { ...main, mediaTypes: ['audio'] }), true)
  assert.equal(
    policy(trusted, 'media', {
      isMainFrame: true,
      requestingUrl: 'http://127.0.0.1:4100/',
      mediaTypes: ['audio'],
    }),
    true,
  )

  assert.equal(policy(trusted, 'media', { ...main, mediaType: 'video' }), false)
  assert.equal(policy(trusted, 'media', { ...main, mediaTypes: ['audio', 'video'] }), false)
  assert.equal(policy(trusted, 'media', { ...main, mediaTypes: [] }), false)
  assert.equal(policy(trusted, 'media', main), false)
  assert.equal(policy(trusted, 'media', { ...main, isMainFrame: false, mediaType: 'audio' }), false)
  assert.equal(policy(trusted, 'media', { securityOrigin: main.securityOrigin, mediaTypes: ['audio'] }), false)
  assert.equal(policy(trusted, 'media', null), false)
  assert.equal(policy(trusted, 'media', undefined), false)
  assert.equal(policy({}, 'media', { ...main, mediaType: 'audio' }), false)
  assert.equal(policy(null, 'media', { ...main, mediaType: 'audio' }), false)
  for (const permission of ['clipboard-read', 'geolocation', 'notifications'])
    assert.equal(policy(trusted, permission, { ...main, mediaType: 'audio' }), false)

  // Electron answers a media check from a subframe as if the main frame asked
  // (isMainFrame: true); the requesting origin still gives it away.
  for (const securityOrigin of ['null', 'https://app-view.example', 'http://127.0.0.1:4101', undefined])
    assert.equal(
      policy(trusted, 'media', { isMainFrame: true, securityOrigin, mediaType: 'audio' }),
      false,
      `a check from ${securityOrigin} is denied`,
    )
  assert.equal(
    policy(trusted, 'media', { isMainFrame: true, requestingUrl: 'about:srcdoc', mediaTypes: ['audio'] }),
    false,
  )
})

test('trustedAudioCapturePolicy matches a file main frame but not an opaque iframe', () => {
  const trusted = {}
  const policy = trustedAudioCapturePolicy(
    () => true,
    () => 'file:///Applications/Terminay.app/dist/index.html',
  )
  assert.equal(
    policy(trusted, 'media', { isMainFrame: true, securityOrigin: 'file:///', mediaType: 'audio' }),
    true,
  )
  assert.equal(
    policy(trusted, 'media', { isMainFrame: true, securityOrigin: 'null', mediaType: 'audio' }),
    false,
  )
})

test('trustedAudioCapturePolicy never matches an origin-less scheme or ambiguous details', () => {
  const trusted = {}
  for (const url of ['data:text/html,loading', 'about:blank', 'blob:http://127.0.0.1:4100/x'])
    assert.equal(
      trustedAudioCapturePolicy(() => true, () => url)(trusted, 'media', {
        isMainFrame: true,
        requestingUrl: url,
        mediaTypes: ['audio'],
      }),
      false,
      `${url} main frame is never trusted`,
    )
  const policy = trustedAudioCapturePolicy(() => true, () => 'http://127.0.0.1:4100/')
  const main = { isMainFrame: true, securityOrigin: 'http://127.0.0.1:4100' }
  assert.equal(policy(trusted, 'media', { ...main, mediaType: 'unknown' }), false)
  assert.equal(policy(trusted, 'media', { ...main, mediaType: 'audio', mediaTypes: ['audio', 'video'] }), false)
  assert.equal(
    trustedAudioCapturePolicy(() => true, () => 'file://server/share/index.html')(trusted, 'media', {
      isMainFrame: true,
      securityOrigin: 'file://server',
      mediaType: 'audio',
    }),
    false,
    'a file URL on a remote host is not a local file origin',
  )
})

test('a policy that throws denies and still answers the request', () => {
  const session = recordingSession()
  secureSessionPermissions(session, () => {
    throw new Error('Object has been destroyed')
  })
  assert.equal(session.check({}, 'media', '', {}), false)
  assert.equal(requested(session, {}, 'media', {}), false)
})
