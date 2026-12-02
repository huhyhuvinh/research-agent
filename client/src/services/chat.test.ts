import { describe, expect, it, vi } from 'vitest'
import { http, HttpResponse } from 'msw'
import { server } from '../test/server'
import { sseEvent, sseStream } from '../test/sse'
import { continueChat, createChat, getAllThreads, getThread, resumeChat, type ResumeEvent } from './chat'

const sseResponse = (chunks: (string | Uint8Array)[]) =>
    new HttpResponse(sseStream(chunks), { headers: { 'Content-Type': 'text/event-stream' } })

/** Runs resumeChat and returns every event passed to onEvent, in order. */
const collectEvents = async (feedback = '') => {
    const events: ResumeEvent[] = []
    await resumeChat('thread-1', feedback, (e) => events.push(e))
    return events
}

describe('createChat', () => {
    it('posts the message to /api/chat and returns the plan', async () => {
        const result = await createChat('Test message')

        expect(result).toEqual({
            thread_id: 'test-thread-1',
            question: 'Test message',
            tasks: [{ team: 'web_search', web_query: 'test query' }],
        })
    })

    it('sends plan_model: null when no model is given', async () => {
        let body: unknown
        server.use(
            http.post('/api/chat', async ({ request }) => {
                body = await request.json()
                return HttpResponse.json({ thread_id: 't', question: 'q', tasks: [] })
            }),
        )

        await createChat('Hello')

        expect(body).toEqual({ message: 'Hello', plan_model: null })
    })

    it('sends plan_model when provided', async () => {
        let body: unknown
        server.use(
            http.post('/api/chat', async ({ request }) => {
                body = await request.json()
                return HttpResponse.json({ thread_id: 't', question: 'q', tasks: [] })
            }),
        )

        await createChat('Hello', 'custom-model')

        expect(body).toEqual({ message: 'Hello', plan_model: 'custom-model' })
    })

    it('rejects with the backend error message', async () => {
        server.use(
            http.post('/api/chat', () => HttpResponse.json({ detail: 'Model not allowed' }, { status: 400 })),
        )

        await expect(createChat('Hello')).rejects.toThrow('Model not allowed')
    })
})

describe('continueChat', () => {
    it('posts the follow-up to the thread URL', async () => {
        let body: unknown
        server.use(
            http.post('/api/chat/:threadId', async ({ request, params }) => {
                body = await request.json()
                return HttpResponse.json({ thread_id: params.threadId, question: 'Follow up question', tasks: [] })
            }),
        )

        const result = await continueChat('thread-123', 'Follow up')

        expect(result.thread_id).toBe('thread-123')
        expect(body).toEqual({ message: 'Follow up', plan_model: null })
    })
})

describe('getAllThreads', () => {
    it('fetches the thread list', async () => {
        const threads = await getAllThreads()

        expect(threads).toHaveLength(2)
        expect(threads[0]).toMatchObject({ thread_id: 'thread-1', title: 'Thread 1' })
    })

    it('rejects when the server errors', async () => {
        server.use(http.get('/api/chat/threads', () => HttpResponse.json({ detail: 'Boom' }, { status: 500 })))

        await expect(getAllThreads()).rejects.toThrow('Boom')
    })
})

describe('getThread', () => {
    it('fetches a specific thread', async () => {
        const thread = await getThread('thread-1')

        expect(thread).toEqual({
            thread_id: 'thread-1',
            status: 'awaiting_review',
            question: 'Test question',
            tasks: [{ team: 'web_search', web_query: 'test query' }],
            messages: [{ role: 'user', content: 'Test question' }],
        })
    })

    it('rejects with the backend message on 404', async () => {
        server.use(
            http.get('/api/chat/:threadId', () => HttpResponse.json({ detail: 'Thread not found' }, { status: 404 })),
        )

        await expect(getThread('missing')).rejects.toThrow('Thread not found')
    })
})

describe('resumeChat', () => {
    it('emits the SSE events in order', async () => {
        const events = await collectEvents()

        expect(events).toEqual([
            { type: 'status', node: 'create_plan', namespace: null, status: 'done' },
            { type: 'status', node: 'search', namespace: null, status: 'done' },
            { type: 'token', content: 'Answer ' },
            { type: 'token', content: 'complete.' },
            { type: 'done' },
        ])
    })

    it('sends the human feedback in the request body', async () => {
        let body: unknown
        server.use(
            http.post('/api/chat/:threadId/resume', async ({ request }) => {
                body = await request.json()
                return sseResponse([sseEvent({ type: 'done' })])
            }),
        )

        await collectEvents('Focus on AI')

        expect(body).toEqual({ human_feedback: 'Focus on AI' })
    })

    it('reassembles an event split across several chunks', async () => {
        server.use(
            http.post('/api/chat/:threadId/resume', () =>
                sseResponse(['data: {"type":"tok', 'en","content":"Hel', 'lo"}\n\n' + sseEvent({ type: 'done' })]),
            ),
        )

        expect(await collectEvents()).toEqual([{ type: 'token', content: 'Hello' }, { type: 'done' }])
    })

    it('handles several events inside one chunk', async () => {
        server.use(
            http.post('/api/chat/:threadId/resume', () =>
                sseResponse([sseEvent({ type: 'token', content: 'a' }) + sseEvent({ type: 'token', content: 'b' })]),
            ),
        )

        expect(await collectEvents()).toEqual([
            { type: 'token', content: 'a' },
            { type: 'token', content: 'b' },
        ])
    })

    it('decodes a multi-byte character split between two chunks', async () => {
        // "ệ" is 3 bytes in UTF-8 (E1 BB 87); cut the stream after the first one.
        const bytes = new TextEncoder().encode(sseEvent({ type: 'token', content: 'Việt' }))
        const cut = bytes.indexOf(0xe1) + 1
        server.use(
            http.post('/api/chat/:threadId/resume', () => sseResponse([bytes.slice(0, cut), bytes.slice(cut)])),
        )

        expect(await collectEvents()).toEqual([{ type: 'token', content: 'Việt' }])
    })

    it('skips malformed and non-data chunks without breaking the stream', async () => {
        server.use(
            http.post('/api/chat/:threadId/resume', () =>
                sseResponse([
                    ': keep-alive\n\n',
                    'data: {not valid json}\n\n',
                    sseEvent({ type: 'token', content: 'ok' }),
                    sseEvent({ type: 'done' }),
                ]),
            ),
        )

        expect(await collectEvents()).toEqual([{ type: 'token', content: 'ok' }, { type: 'done' }])
    })

    it('rejects when the response has no body', async () => {
        server.use(http.post('/api/chat/:threadId/resume', () => new HttpResponse(null, { status: 200 })))

        await expect(collectEvents()).rejects.toThrow('Empty response stream')
    })

    it('rejects with the backend message when the request fails', async () => {
        server.use(
            http.post('/api/chat/:threadId/resume', () =>
                HttpResponse.json({ detail: 'Thread is not awaiting review' }, { status: 409 }),
            ),
        )

        await expect(collectEvents()).rejects.toThrow('Thread is not awaiting review')
    })

    it('propagates an abort and emits no events', async () => {
        // Same reason as in client.test.ts: fetch is stubbed to reject like an aborted request.
        const abortError = new DOMException('Aborted', 'AbortError')
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(abortError))
        const onEvent = vi.fn()

        await expect(resumeChat('thread-1', '', onEvent, new AbortController().signal)).rejects.toBe(abortError)

        expect(onEvent).not.toHaveBeenCalled()
    })
})
