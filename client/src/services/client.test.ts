import { afterEach, describe, expect, it, vi } from 'vitest'
import { delay, http, HttpResponse } from 'msw'
import { server } from '../test/server'
import { apiFetch, setAuthFailureHandler, tokenStorage } from './client'

// The auth-failure handler is module state, so neutralise it after every test.
afterEach(() => setAuthFailureHandler(() => { }))

describe('tokenStorage', () => {
    it('returns null when nothing is stored', () => {
        expect(tokenStorage.getAccess()).toBeNull()
        expect(tokenStorage.getRefresh()).toBeNull()
    })

    it('stores and retrieves both tokens', () => {
        tokenStorage.setTokens('access-123', 'refresh-456')

        expect(tokenStorage.getAccess()).toBe('access-123')
        expect(tokenStorage.getRefresh()).toBe('refresh-456')
    })

    it('clears both tokens', () => {
        tokenStorage.setTokens('access-123', 'refresh-456')

        tokenStorage.clear()

        expect(tokenStorage.getAccess()).toBeNull()
        expect(tokenStorage.getRefresh()).toBeNull()
    })
})

describe('apiFetch', () => {
    describe('request headers', () => {
        const captureHeaders = () => {
            const seen: Headers[] = []
            server.use(
                http.post('/api/test', ({ request }) => {
                    seen.push(request.headers)
                    return HttpResponse.json({ ok: true })
                }),
            )
            return seen
        }

        it('sends the Bearer token when one is stored', async () => {
            tokenStorage.setTokens('test-token', 'test-refresh')
            const seen = captureHeaders()

            const res = await apiFetch('/api/test', { method: 'POST', body: '{}' })

            expect(res.ok).toBe(true)
            expect(seen[0].get('Authorization')).toBe('Bearer test-token')
        })

        it('sends no Authorization header when there is no token', async () => {
            const seen = captureHeaders()

            await apiFetch('/api/test', { method: 'POST', body: '{}' })

            expect(seen[0].get('Authorization')).toBeNull()
        })

        it('omits Authorization when skipAuth is true, even with a stored token', async () => {
            tokenStorage.setTokens('test-token', 'test-refresh')
            const seen = captureHeaders()

            await apiFetch('/api/test', { method: 'POST', body: '{}', skipAuth: true })

            expect(seen[0].get('Authorization')).toBeNull()
        })

        it('sets a JSON content type for string bodies', async () => {
            const seen = captureHeaders()

            await apiFetch('/api/test', { method: 'POST', body: JSON.stringify({ a: 1 }) })

            expect(seen[0].get('Content-Type')).toBe('application/json')
        })

        it('does not force JSON content type for URLSearchParams bodies', async () => {
            const seen = captureHeaders()

            await apiFetch('/api/test', { method: 'POST', body: new URLSearchParams({ a: '1' }) })

            expect(seen[0].get('Content-Type')).toContain('application/x-www-form-urlencoded')
        })

        it('lets caller headers override the defaults', async () => {
            const seen = captureHeaders()

            await apiFetch('/api/test', {
                method: 'POST',
                body: '{}',
                headers: { 'Content-Type': 'text/plain' },
            })

            expect(seen[0].get('Content-Type')).toBe('text/plain')
        })
    })

    describe('error handling', () => {
        it('throws the backend `detail` message on a non-ok response', async () => {
            server.use(
                http.get('/api/test', () => HttpResponse.json({ detail: 'Bad request' }, { status: 400 })),
            )

            await expect(apiFetch('/api/test')).rejects.toThrow('Bad request')
        })

        it('falls back to the status code when the body is not JSON', async () => {
            server.use(
                http.get('/api/test', () => new HttpResponse('<html>Bad gateway</html>', { status: 502 })),
            )

            await expect(apiFetch('/api/test')).rejects.toThrow('Request failed (502)')
        })

        it('falls back to the status code when `detail` is not a string', async () => {
            // FastAPI validation errors return `detail` as an array
            server.use(
                http.get('/api/test', () =>
                    HttpResponse.json({ detail: [{ msg: 'field required' }] }, { status: 422 }),
                ),
            )

            await expect(apiFetch('/api/test')).rejects.toThrow('Request failed (422)')
        })

        it('turns network failures into a friendly message', async () => {
            server.use(http.get('/api/test', () => HttpResponse.error()))

            await expect(apiFetch('/api/test')).rejects.toThrow('Cannot reach the server. Please try again.')
        })

        it('rethrows AbortError untouched so callers can detect cancellation', async () => {
            // A real AbortSignal can't be used here: jsdom's AbortSignal is rejected by
            // Node's fetch. So fetch is stubbed to reject exactly like an aborted request.
            const abortError = new DOMException('Aborted', 'AbortError')
            vi.stubGlobal('fetch', vi.fn().mockRejectedValue(abortError))

            await expect(apiFetch('/api/test')).rejects.toBe(abortError)
        })
    })

    describe('401 handling and token refresh', () => {
        /** Protected endpoint: only accepts the refreshed token. Records every Authorization header. */
        const protectedEndpoint = () => {
            const seen: (string | null)[] = []
            server.use(
                http.get('/api/test', ({ request }) => {
                    const auth = request.headers.get('Authorization')
                    seen.push(auth)
                    return auth === 'Bearer new-access-token'
                        ? HttpResponse.json({ ok: true })
                        : HttpResponse.json({ detail: 'Not authenticated' }, { status: 401 })
                }),
            )
            return seen
        }

        it('refreshes on 401, retries with the new token and stores the new pair', async () => {
            tokenStorage.setTokens('old-access', 'old-refresh')
            const seen = protectedEndpoint()

            const res = await apiFetch('/api/test')

            expect(res.ok).toBe(true)
            expect(seen).toEqual(['Bearer old-access', 'Bearer new-access-token'])
            expect(tokenStorage.getAccess()).toBe('new-access-token')
            expect(tokenStorage.getRefresh()).toBe('new-refresh-token')
        })

        it('sends the stored refresh token to /api/auth/refresh', async () => {
            tokenStorage.setTokens('old-access', 'old-refresh')
            protectedEndpoint()
            let body: unknown
            server.use(
                http.post('/api/auth/refresh', async ({ request }) => {
                    body = await request.json()
                    return HttpResponse.json({ access_token: 'new-access-token', refresh_token: 'new-refresh-token' })
                }),
            )

            await apiFetch('/api/test')

            expect(body).toEqual({ refresh_token: 'old-refresh' })
        })

        it('runs only one refresh for concurrent 401s', async () => {
            tokenStorage.setTokens('old-access', 'old-refresh')
            protectedEndpoint()
            let refreshCalls = 0
            server.use(
                http.post('/api/auth/refresh', async () => {
                    refreshCalls++
                    await delay(50) // keep the refresh in flight while the 2nd 401 arrives
                    return HttpResponse.json({ access_token: 'new-access-token', refresh_token: 'new-refresh-token' })
                }),
            )

            const [a, b] = await Promise.all([apiFetch('/api/test'), apiFetch('/api/test')])

            expect(a.ok).toBe(true)
            expect(b.ok).toBe(true)
            expect(refreshCalls).toBe(1)
        })

        it('clears tokens, notifies the auth-failure handler and throws when the refresh is rejected', async () => {
            tokenStorage.setTokens('old-access', 'invalid') // default handler rejects 'invalid'
            protectedEndpoint()
            const onAuthFailure = vi.fn()
            setAuthFailureHandler(onAuthFailure)

            await expect(apiFetch('/api/test')).rejects.toThrow('Not authenticated')

            expect(tokenStorage.getAccess()).toBeNull()
            expect(tokenStorage.getRefresh()).toBeNull()
            expect(onAuthFailure).toHaveBeenCalledTimes(1)
        })

        it('keeps the tokens and does not log out when the refresh call fails on the network', async () => {
            tokenStorage.setTokens('old-access', 'old-refresh')
            protectedEndpoint()
            server.use(http.post('/api/auth/refresh', () => HttpResponse.error()))
            const onAuthFailure = vi.fn()
            setAuthFailureHandler(onAuthFailure)

            await expect(apiFetch('/api/test')).rejects.toThrow('Not authenticated')

            expect(tokenStorage.getAccess()).toBe('old-access')
            expect(tokenStorage.getRefresh()).toBe('old-refresh')
            expect(onAuthFailure).not.toHaveBeenCalled()
        })

        it('does not try to refresh when skipAuth is true', async () => {
            let refreshCalls = 0
            server.use(
                http.post('/api/auth/login', () =>
                    HttpResponse.json({ detail: 'Incorrect email or password' }, { status: 401 }),
                ),
                http.post('/api/auth/refresh', () => {
                    refreshCalls++
                    return HttpResponse.json({})
                }),
            )
            tokenStorage.setTokens('old-access', 'old-refresh')

            await expect(
                apiFetch('/api/auth/login', { method: 'POST', body: '{}', skipAuth: true }),
            ).rejects.toThrow('Incorrect email or password')

            expect(refreshCalls).toBe(0)
        })

        it('calls the auth-failure handler when a 401 arrives and nobody is logged in', async () => {
            protectedEndpoint()
            const onAuthFailure = vi.fn()
            setAuthFailureHandler(onAuthFailure)

            await expect(apiFetch('/api/test')).rejects.toThrow('Not authenticated')

            expect(onAuthFailure).toHaveBeenCalledTimes(1)
        })

        // client.ts only calls the handler when `!tokenStorage.getAccess()`. If the user has an
        // (expired) access token but NO refresh token, refreshAccessToken() returns null without
        // clearing anything, so the session is never ended. Decide the intended behaviour, then
        // turn this into a real test.
        it.todo('logs the user out on 401 when an access token exists but there is no refresh token')
    })
})
