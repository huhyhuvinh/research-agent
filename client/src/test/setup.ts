import '@testing-library/jest-dom/vitest'
import { afterAll, afterEach, beforeAll, vi } from 'vitest'
import { server } from './server'

// jsdom already ships a working localStorage, so it is NOT mocked here:
// tests assert on real stored values instead of on setItem() calls.

// jsdom doesn't implement scrollIntoView (Chat calls it after every update)
Element.prototype.scrollIntoView = vi.fn()

// Chat uses crypto.randomUUID() for turn ids. Recent jsdom/Node provide it;
// this fallback only kicks in on environments that don't.
if (typeof globalThis.crypto?.randomUUID !== 'function') {
    let n = 0
    Object.defineProperty(globalThis, 'crypto', {
        configurable: true,
        value: { randomUUID: () => `test-uuid-${++n}` },
    })
}

// MSW intercepts fetch, so no `global.fetch = vi.fn()` is needed.
// Unhandled requests fail the test instead of silently hitting the network.
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))

afterEach(() => {
    server.resetHandlers()
    localStorage.clear()
})

afterAll(() => server.close())
