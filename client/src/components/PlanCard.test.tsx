import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PlanCard from './PlanCard'

const FEEDBACK_LABEL = 'Feedback on the plan (leave blank to approve)'

const mockPlan = {
    question: 'What is attention?',
    tasks: [
        { team: 'web_search' as const, web_query: 'attention mechanism' },
        { team: 'paper_search' as const, paper_query: { title: 'Attention Is All You Need', author: 'Vaswani' } },
    ],
}

type Plan = Parameters<typeof PlanCard>[0]['plan']

// Stateless render: `feedback` is fixed by the test (good for checking what the props produce).
const renderStatic = ({ plan = mockPlan, feedback = '' }: { plan?: Plan; feedback?: string } = {}) => {
    const onFeedback = vi.fn()
    const onApprove = vi.fn()
    render(<PlanCard plan={plan} feedback={feedback} onFeedback={onFeedback} onApprove={onApprove} />)
    return { onFeedback, onApprove, user: userEvent.setup() }
}

// Stateful render: the parent owns `feedback`, like Chat does (good for typing flows).
const renderWithState = () => {
    const onApprove = vi.fn()
    const Harness = () => {
        const [feedback, setFeedback] = useState('')
        return <PlanCard plan={mockPlan} feedback={feedback} onFeedback={setFeedback} onApprove={onApprove} />
    }
    render(<Harness />)
    return { onApprove, user: userEvent.setup() }
}

describe('PlanCard', () => {
    describe('content', () => {
        it('renders the question', () => {
            renderStatic()

            expect(screen.getByText('What is attention?')).toBeInTheDocument()
        })

        it('renders a web_search task by its query and a paper_search task by its paper title', () => {
            renderStatic()

            expect(screen.getByText('attention mechanism')).toBeInTheDocument()
            expect(screen.getByText('Attention Is All You Need')).toBeInTheDocument()
        })

        it('renders one team chip per task', () => {
            renderStatic()

            expect(screen.getByText('web_search')).toBeInTheDocument()
            expect(screen.getByText('paper_search')).toBeInTheDocument()
        })

        it('renders one list item per task, including repeated teams', () => {
            renderStatic({
                plan: {
                    question: 'Q',
                    tasks: [
                        { team: 'web_search', web_query: 'first' },
                        { team: 'web_search', web_query: 'second' },
                    ],
                },
            })

            expect(screen.getAllByRole('listitem')).toHaveLength(2)
            expect(screen.getAllByText('web_search')).toHaveLength(2)
        })

        it('does not crash when a task has no query (web_query / paper_query are optional or null)', () => {
            renderStatic({
                plan: {
                    question: 'Q',
                    tasks: [
                        { team: 'web_search', web_query: null },
                        { team: 'paper_search', paper_query: null },
                        { team: 'paper_search' },
                    ],
                },
            })

            expect(screen.getAllByRole('listitem')).toHaveLength(3)
            expect(screen.getAllByText('paper_search')).toHaveLength(2)
        })

        it('renders without list items when the plan has no tasks', () => {
            renderStatic({ plan: { question: 'Only a question', tasks: [] } })

            expect(screen.getByText('Only a question')).toBeInTheDocument()
            expect(screen.queryAllByRole('listitem')).toHaveLength(0)
        })
    })

    describe('action button', () => {
        it('says "Approve & run" when feedback is empty', () => {
            renderStatic({ feedback: '' })

            expect(screen.getByRole('button', { name: 'Approve & run' })).toBeInTheDocument()
            expect(screen.queryByRole('button', { name: 'Revise plan' })).not.toBeInTheDocument()
        })

        it('still says "Approve & run" when feedback is only whitespace', () => {
            renderStatic({ feedback: '   ' })

            expect(screen.getByRole('button', { name: 'Approve & run' })).toBeInTheDocument()
        })

        it('says "Revise plan" when feedback is provided', () => {
            renderStatic({ feedback: 'Some feedback' })

            expect(screen.getByRole('button', { name: 'Revise plan' })).toBeInTheDocument()
            expect(screen.queryByRole('button', { name: 'Approve & run' })).not.toBeInTheDocument()
        })

        it('calls onApprove when clicked without feedback', async () => {
            const { user, onApprove } = renderStatic()

            await user.click(screen.getByRole('button', { name: 'Approve & run' }))

            expect(onApprove).toHaveBeenCalledTimes(1)
        })

        it('calls onApprove when clicked with feedback ("Revise plan" uses the same callback)', async () => {
            const { user, onApprove } = renderStatic({ feedback: 'Focus on AI' })

            await user.click(screen.getByRole('button', { name: 'Revise plan' }))

            expect(onApprove).toHaveBeenCalledTimes(1)
        })
    })

    describe('feedback field', () => {
        it('shows the current feedback value', () => {
            renderStatic({ feedback: 'Some feedback' })

            expect(screen.getByLabelText(FEEDBACK_LABEL)).toHaveValue('Some feedback')
        })

        it('reports typing through onFeedback', async () => {
            const { user, onFeedback } = renderStatic()

            await user.type(screen.getByLabelText(FEEDBACK_LABEL), 'A')

            expect(onFeedback).toHaveBeenCalledWith('A')
        })

        it('switches the button to "Revise plan" once the user types feedback', async () => {
            const { user } = renderWithState()

            await user.type(screen.getByLabelText(FEEDBACK_LABEL), 'Focus on AI')

            expect(screen.getByLabelText(FEEDBACK_LABEL)).toHaveValue('Focus on AI')
            expect(screen.getByRole('button', { name: 'Revise plan' })).toBeInTheDocument()
        })

        it('goes back to "Approve & run" when the feedback is cleared again', async () => {
            const { user } = renderWithState()
            const field = screen.getByLabelText(FEEDBACK_LABEL)

            await user.type(field, 'x')
            await user.clear(field)

            expect(screen.getByRole('button', { name: 'Approve & run' })).toBeInTheDocument()
        })
    })
})
