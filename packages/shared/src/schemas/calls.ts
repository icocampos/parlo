import { z } from 'zod'

export const callMessageSchema = z.object({
  role: z.enum(['learner', 'tutor']),
  content: z.string().trim().min(1).max(2_000),
  occurredAt: z.string().datetime(),
})

export const createCallSchema = z.object({
  language: z.string().trim().min(2).max(12),
  level: z.string().trim().min(2).max(24),
  recordingEnabled: z.boolean().default(false),
})

export const finishCallSchema = z.object({
  endedAt: z.string().datetime(),
  durationSeconds: z.number().int().min(0).max(86_400),
  recordingExpiresAt: z.string().datetime().nullable().optional(),
  messages: z.array(callMessageSchema).max(500),
})

export type CallMessageInput = z.infer<typeof callMessageSchema>
export type CreateCallInput = z.infer<typeof createCallSchema>
export type FinishCallInput = z.infer<typeof finishCallSchema>

export type CallSummary = {
  id: string
  language: string
  level: string
  startedAt: string
  endedAt: string | null
  durationSeconds: number
  recordingEnabled: boolean
  recordingExpiresAt: string | null
  messageCount: number
  preview: string | null
}

export type CallDetail = CallSummary & { messages: CallMessageInput[] }
