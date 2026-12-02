import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import Chat from './Chat'
import { continueChat, createChat, getThread, resumeChat, type ResumeEvent } from '../services/chat'
import type { ChatResponse, ChatStatusResponse, Task } from '../types'

// ---- Mocks ---------------------------------------------------------------

vi.mock('../services/chat', () => ({
    createChat: vi.fn(),
    continueChat: vi.fn(),
    getThread: vi.fn(),
    resumeChat: vi.fn(),
}))

// A stable fetchThreads reference: a fresh vi.fn() on every render could retrigger effects.
const { fetchThreads } = vi.hoisted(() => ({ fetchThreads: vi.fn() }))
vi.mock('../store/useThreadStore', () => ({
    useThreadActions: () => ({ fetchThreads }),
}))

// ---- Helpers -------------------------------------------------------------

const ASK_PLACEHOLDER = 'Ask a research question'
const REVIEW_PLACEHOLDER = 'Review the plan above to continue'
const FEEDBACK_LABEL = 'Feedback on the plan (leave blank to approve)'

const webTask = (query: string): Task => ({ team: 'web_search', web_query: query })

const makePlan = (over: Partial<ChatResponse> = {}) =>
    ({
        thread_id: 'thread-1',
        question: 'Refined question',
        tasks: [webTask('test query')],
        ...over,
    }) as ChatResponse

// Cast through unknown: I haven't seen the exact `status` union in types.ts.
const makeThread = (over: Record<string, unknown> = {}) =>
    ({
        thread_id: 'thread-1',
        status: 'completed',
        question: '',
        tasks: [],
        messages: [],
        ...over,
    }) as unknown as ChatStatusResponse

/** Make resumeChat emit the given events, then finish. */
const mockStream = (events: ResumeEvent[]) =>
    vi.mocked(resumeChat).mockImplementation(async (_id, _feedback, onEvent) => {
        for (const event of events) onEvent(event)
    })

const deferred = <T,>() => {
    let resolve!: (value: T) => void
    let reject!: (reason: unknown) => void
    const promise = new Promise<T>((res, rej) => {
        resolve = res
        reject = rej
    })
    return { promise, resolve, reject }
}

const LocationProbe = () => <div data-testid="location">{useLocation().pathname}</div>

// Mirrors the routes in App.tsx. The links let tests navigate like the Sidebar does.
const renderChat = (initialPath = '/') =>
    render(
        <MemoryRouter initialEntries={[initialPath]}>
            <Link to="/">New chat</Link>
            <Routes>
                <Route path="/" element={<Chat />} />
                <Route path="/chat/:threadId" element={<Chat />} />
            </Routes>
            <LocationProbe />
        </MemoryRouter>,
    )

type User = ReturnType<typeof userEvent.setup>

const sendMessage = async (user: User, text: string) => {
    await user.type(screen.getByPlaceholderText(ASK_PLACEHOLDER), text)
    await user.click(screen.getByRole('button', { name: 'Send' }))
}

/** Sends a first message and waits until the plan is shown for review. */
const sendAndWaitForPlan = async (user: User, text = 'My question') => {
    await sendMessage(user, text)
    await screen.findByRole('button', { name: 'Approve & run' })
}

const doneStream: ResumeEvent[] = [
    { type: 'token', content: 'Answer ' },
    { type: 'token', content: 'complete.' },
    { type: 'done' },
]

// ---- Tests ---------------------------------------------------------------

describe('Chat', () => {
    beforeEach(() => {
        // clearMocks only clears call history; implementations are set per test.
        vi.mocked(createChat).mockReset()
        vi.mocked(continueChat).mockReset()
        vi.mocked(getThread).mockReset()
        vi.mocked(resumeChat).mockReset()
    })

    describe('new chat', () => {
        it('shows the empty state with the composer', () => {
            renderChat()

            expect(screen.getByText('What would you like to research?')).toBeInTheDocument()
            expect(screen.getByPlaceholderText(ASK_PLACEHOLDER)).toBeInTheDocument()
            expect(getThread).not.toHaveBeenCalled()
        })

        it('sends the message and shows the plan for review', async () => {
            const user = userEvent.setup()
            vi.mocked(createChat).mockResolvedValue(makePlan())
            renderChat()

            await sendMessage(user, 'My question')

            expect(createChat).toHaveBeenCalledWith('My question')
            expect(await screen.findByText('Search plan')).toBeInTheDocument()
            expect(screen.getByText('My question')).toBeInTheDocument() // user bubble
            expect(screen.getByText('Refined question')).toBeInTheDocument() // plan question
            expect(screen.getByText('test query')).toBeInTheDocument()
            expect(screen.getByRole('button', { name: 'Approve & run' })).toBeInTheDocument()
        })

        it('navigates to the new thread, refreshes the sidebar list and does not reload the thread', async () => {
            const user = userEvent.setup()
            vi.mocked(createChat).mockResolvedValue(makePlan())
            renderChat()

            await sendAndWaitForPlan(user)

            expect(screen.getByTestId('location')).toHaveTextContent('/chat/thread-1')
            expect(fetchThreads).toHaveBeenCalledTimes(1)
            expect(getThread).not.toHaveBeenCalled()
        })

        it('shows "Planning..." and locks the composer while the plan is being created', async () => {
            const user = userEvent.setup()
            const pending = deferred<ChatResponse>()
            vi.mocked(createChat).mockReturnValue(pending.promise)
            renderChat()

            await sendMessage(user, 'My question')

            expect(screen.getByText('Planning...')).toBeInTheDocument()
            expect(screen.getByPlaceholderText(ASK_PLACEHOLDER)).toBeDisabled()

            await act(async () => pending.resolve(makePlan()))

            expect(screen.queryByText('Planning...')).not.toBeInTheDocument()
        })

        it('locks the composer with a hint while the plan awaits review', async () => {
            const user = userEvent.setup()
            vi.mocked(createChat).mockResolvedValue(makePlan())
            renderChat()

            await sendAndWaitForPlan(user)

            const composer = screen.getByPlaceholderText(REVIEW_PLACEHOLDER)
            expect(composer).toBeDisabled()
        })

        it('does not send an empty or whitespace-only message', async () => {
            const user = userEvent.setup()
            renderChat()

            await user.type(screen.getByPlaceholderText(ASK_PLACEHOLDER), '   ')

            expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
            expect(createChat).not.toHaveBeenCalled()
        })

        it('trims the message before sending it', async () => {
            const user = userEvent.setup()
            vi.mocked(createChat).mockResolvedValue(makePlan())
            renderChat()

            await sendMessage(user, '  padded question  ')

            expect(createChat).toHaveBeenCalledWith('padded question')
        })
    })

    describe('approving and revising the plan', () => {
        it('approves with empty feedback and streams the answer', async () => {
            const user = userEvent.setup()
            vi.mocked(createChat).mockResolvedValue(makePlan())
            mockStream([{ type: 'status', node: 'search', namespace: null, status: 'done' }, ...doneStream])
            renderChat()
            await sendAndWaitForPlan(user)

            await user.click(screen.getByRole('button', { name: 'Approve & run' }))

            expect(await screen.findByText('Answer complete.')).toBeInTheDocument()
            expect(resumeChat).toHaveBeenCalledWith('thread-1', '', expect.any(Function))
            expect(screen.getByText('Steps (1)')).toBeInTheDocument()
            expect(screen.getByText('search: done')).toBeInTheDocument()
            expect(screen.queryByRole('button', { name: 'Approve & run' })).not.toBeInTheDocument()
        })

        it('unlocks the composer once the answer is complete', async () => {
            const user = userEvent.setup()
            vi.mocked(createChat).mockResolvedValue(makePlan())
            mockStream(doneStream)
            renderChat()
            await sendAndWaitForPlan(user)

            await user.click(screen.getByRole('button', { name: 'Approve & run' }))

            await waitFor(() => expect(screen.getByPlaceholderText(ASK_PLACEHOLDER)).toBeEnabled())
        })

        it('shows "Researching..." until the first token arrives', async () => {
            const user = userEvent.setup()
            const pending = deferred<void>()
            vi.mocked(createChat).mockResolvedValue(makePlan())
            vi.mocked(resumeChat).mockReturnValue(pending.promise)
            renderChat()
            await sendAndWaitForPlan(user)

            await user.click(screen.getByRole('button', { name: 'Approve & run' }))

            expect(screen.getByText('Researching...')).toBeInTheDocument()

            await act(async () => pending.resolve())
        })

        it('sends the typed feedback when revising', async () => {
            const user = userEvent.setup()
            vi.mocked(createChat).mockResolvedValue(makePlan())
            mockStream([{ type: 'needs_review', question: 'Narrowed question', tasks: [webTask('ai query')] }])
            renderChat()
            await sendAndWaitForPlan(user)

            await user.type(screen.getByLabelText(FEEDBACK_LABEL), 'Focus on AI')
            await user.click(screen.getByRole('button', { name: 'Revise plan' }))

            expect(resumeChat).toHaveBeenCalledWith('thread-1', 'Focus on AI', expect.any(Function))
        })

        it('shows the re-planned review and clears the feedback box after a revision', async () => {
            const user = userEvent.setup()
            vi.mocked(createChat).mockResolvedValue(makePlan())
            mockStream([{ type: 'needs_review', question: 'Narrowed question', tasks: [webTask('ai query')] }])
            renderChat()
            await sendAndWaitForPlan(user)

            await user.type(screen.getByLabelText(FEEDBACK_LABEL), 'Focus on AI')
            await user.click(screen.getByRole('button', { name: 'Revise plan' }))

            expect(await screen.findByText('Narrowed question')).toBeInTheDocument()
            expect(screen.getByText('ai query')).toBeInTheDocument()
            expect(screen.getByLabelText(FEEDBACK_LABEL)).toHaveValue('')
            expect(screen.getByRole('button', { name: 'Approve & run' })).toBeInTheDocument()
            // Still waiting for the user, so the composer stays locked
            expect(screen.getByPlaceholderText(REVIEW_PLACEHOLDER)).toBeDisabled()
        })
    })

    describe('follow-up questions', () => {
        it('continues the existing thread instead of creating a new one', async () => {
            const user = userEvent.setup()
            vi.mocked(createChat).mockResolvedValue(makePlan())
            vi.mocked(continueChat).mockResolvedValue(
                makePlan({ question: 'Follow-up plan', tasks: [webTask('follow up query')] }),
            )
            mockStream(doneStream)
            renderChat()
            await sendAndWaitForPlan(user)
            await user.click(screen.getByRole('button', { name: 'Approve & run' }))
            await waitFor(() => expect(screen.getByPlaceholderText(ASK_PLACEHOLDER)).toBeEnabled())

            await sendMessage(user, 'Follow up')

            expect(await screen.findByText('Follow-up plan')).toBeInTheDocument()
            expect(continueChat).toHaveBeenCalledWith('thread-1', 'Follow up')
            expect(createChat).toHaveBeenCalledTimes(1)
            expect(fetchThreads).toHaveBeenCalledTimes(1) // only the first message adds a sidebar entry
            expect(screen.getByTestId('location')).toHaveTextContent('/chat/thread-1')
            // Earlier turn is still on screen
            expect(screen.getByText('My question')).toBeInTheDocument()
            expect(screen.getByText('Answer complete.')).toBeInTheDocument()
        })
    })

    describe('errors', () => {
        it('shows the error when creating the plan fails and unlocks the composer', async () => {
            const user = userEvent.setup()
            vi.mocked(createChat).mockRejectedValue(new Error('Server down'))
            renderChat()

            await sendMessage(user, 'My question')

            expect(await screen.findByRole('alert')).toHaveTextContent('Server down')
            expect(screen.queryByText('Planning...')).not.toBeInTheDocument()
            expect(screen.getByPlaceholderText(ASK_PLACEHOLDER)).toBeEnabled()
            expect(fetchThreads).not.toHaveBeenCalled()
        })

        it('uses a generic message when a non-Error is thrown', async () => {
            const user = userEvent.setup()
            vi.mocked(createChat).mockRejectedValue('boom')
            renderChat()

            await sendMessage(user, 'My question')

            expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong')
        })

        it('shows the message of a stream "error" event', async () => {
            const user = userEvent.setup()
            vi.mocked(createChat).mockResolvedValue(makePlan())
            mockStream([{ type: 'error', message: 'Search provider failed' }])
            renderChat()
            await sendAndWaitForPlan(user)

            await user.click(screen.getByRole('button', { name: 'Approve & run' }))

            expect(await screen.findByRole('alert')).toHaveTextContent('Search provider failed')
            expect(screen.getByPlaceholderText(ASK_PLACEHOLDER)).toBeEnabled()
        })

        it('explains a rate limit and names the step that hit it', async () => {
            const user = userEvent.setup()
            vi.mocked(createChat).mockResolvedValue(makePlan())
            mockStream([{ type: 'rate_limited', node: 'search', wait_seconds: null }])
            renderChat()
            await sendAndWaitForPlan(user)

            await user.click(screen.getByRole('button', { name: 'Approve & run' }))

            expect(await screen.findByRole('alert')).toHaveTextContent(
                "Daily rate limit reached at step 'search', please try again later",
            )
        })

        it('shows the error when the resume request itself fails', async () => {
            const user = userEvent.setup()
            vi.mocked(createChat).mockResolvedValue(makePlan())
            vi.mocked(resumeChat).mockRejectedValue(new Error('Connection lost'))
            renderChat()
            await sendAndWaitForPlan(user)

            await user.click(screen.getByRole('button', { name: 'Approve & run' }))

            expect(await screen.findByRole('alert')).toHaveTextContent('Connection lost')
        })

        it('does not mark a failed turn as done', async () => {
            const user = userEvent.setup()
            vi.mocked(createChat).mockResolvedValue(makePlan())
            mockStream([{ type: 'error', message: 'Search provider failed' }])
            renderChat()
            await sendAndWaitForPlan(user)

            await user.click(screen.getByRole('button', { name: 'Approve & run' }))

            await screen.findByRole('alert')
            expect(screen.queryByText('Researching...')).not.toBeInTheDocument()
        })
    })

    describe('existing thread (/chat/:threadId)', () => {
        it('loads the thread history from the route', async () => {
            vi.mocked(getThread).mockResolvedValue(
                makeThread({
                    messages: [
                        { role: 'user', content: 'Existing question' },
                        { role: 'assistant', content: 'Existing answer' },
                    ],
                }),
            )

            renderChat('/chat/thread-1')

            expect(await screen.findByText('Existing question')).toBeInTheDocument()
            expect(screen.getByText('Existing answer')).toBeInTheDocument()
            expect(getThread).toHaveBeenCalledWith('thread-1')
        })

        it('shows "Loading..." while the thread is being fetched', async () => {
            const pending = deferred<ChatStatusResponse>()
            vi.mocked(getThread).mockReturnValue(pending.promise)

            renderChat('/chat/thread-1')

            expect(await screen.findByText('Loading...')).toBeInTheDocument()

            await act(async () => pending.resolve(makeThread()))
            expect(screen.queryByText('Loading...')).not.toBeInTheDocument()
        })

        it('rebuilds several question/answer turns in order', async () => {
            vi.mocked(getThread).mockResolvedValue(
                makeThread({
                    messages: [
                        { role: 'user', content: 'First question' },
                        { role: 'assistant', content: 'First answer' },
                        { role: 'user', content: 'Second question' },
                        { role: 'assistant', content: 'Second answer' },
                    ],
                }),
            )

            renderChat('/chat/thread-1')

            await screen.findByText('Second answer')
            const text = document.body.textContent ?? ''
            const order = ['First question', 'First answer', 'Second question', 'Second answer'].map((s) =>
                text.indexOf(s),
            )
            expect(order.every((i) => i >= 0)).toBe(true)
            expect([...order].sort((a, b) => a - b)).toEqual(order)
        })

        it('shows the pending plan when the thread is awaiting review, and approving uses the route thread id', async () => {
            const user = userEvent.setup()
            vi.mocked(getThread).mockResolvedValue(
                makeThread({
                    status: 'awaiting_review',
                    question: 'Pending plan question',
                    tasks: [webTask('pending query')],
                    messages: [{ role: 'user', content: 'Original question' }],
                }),
            )
            mockStream(doneStream)

            renderChat('/chat/thread-9')

            expect(await screen.findByText('Pending plan question')).toBeInTheDocument()
            expect(screen.getByText('pending query')).toBeInTheDocument()
            expect(screen.getByPlaceholderText(REVIEW_PLACEHOLDER)).toBeDisabled()

            await user.click(screen.getByRole('button', { name: 'Approve & run' }))

            expect(await screen.findByText('Answer complete.')).toBeInTheDocument()
            expect(resumeChat).toHaveBeenCalledWith('thread-9', '', expect.any(Function))
        })

        it('shows the error when the thread fails to load', async () => {
            vi.mocked(getThread).mockRejectedValue(new Error('Thread not found'))

            renderChat('/chat/missing')

            expect(await screen.findByRole('alert')).toHaveTextContent('Thread not found')
            expect(screen.queryByText('Loading...')).not.toBeInTheDocument()
        })

        it('uses a generic message when loading fails with a non-Error', async () => {
            vi.mocked(getThread).mockRejectedValue('boom')

            renderChat('/chat/missing')

            expect(await screen.findByRole('alert')).toHaveTextContent('Failed to load chat')
        })

        it('resets to the empty state when the user starts a new chat', async () => {
            const user = userEvent.setup()
            vi.mocked(getThread).mockResolvedValue(
                makeThread({
                    messages: [
                        { role: 'user', content: 'Existing question' },
                        { role: 'assistant', content: 'Existing answer' },
                    ],
                }),
            )
            renderChat('/chat/thread-1')
            await screen.findByText('Existing answer')

            await user.click(screen.getByRole('link', { name: 'New chat' }))

            expect(await screen.findByText('What would you like to research?')).toBeInTheDocument()
            expect(screen.queryByText('Existing answer')).not.toBeInTheDocument()
        })

        it('ignores a thread response that arrives after the user switched to a new chat', async () => {
            const user = userEvent.setup()
            const pending = deferred<ChatStatusResponse>()
            vi.mocked(getThread).mockReturnValue(pending.promise)
            renderChat('/chat/thread-1')
            await screen.findByText('Loading...')

            await user.click(screen.getByRole('link', { name: 'New chat' }))
            await screen.findByText('What would you like to research?')

            await act(async () =>
                pending.resolve(
                    makeThread({
                        messages: [
                            { role: 'user', content: 'Stale question' },
                            { role: 'assistant', content: 'Stale answer' },
                        ],
                    }),
                ),
            )

            expect(screen.queryByText('Stale question')).not.toBeInTheDocument()
            expect(screen.queryByText('Stale answer')).not.toBeInTheDocument()
            expect(screen.getByText('What would you like to research?')).toBeInTheDocument()
        })
    })
})
