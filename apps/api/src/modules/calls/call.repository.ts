import { and, desc, eq } from 'drizzle-orm'
import type { FinishCallInput } from '@parlo/shared'
import type { Database } from '../../shared/database/client.js'
import { calls } from '../../shared/database/schema.js'

export class CallRepository {
  constructor(private readonly db: Database) {}

  async create(userId: string, language: string, level: string, recordingEnabled: boolean) {
    const [call] = await this.db.insert(calls).values({ userId, language, level, recordingEnabled }).returning()
    if (!call) throw new Error('Failed to create call')
    return call
  }

  list(userId: string) {
    return this.db.select().from(calls).where(eq(calls.userId, userId)).orderBy(desc(calls.startedAt)).limit(100)
  }

  find(userId: string, id: string) {
    return this.db.query.calls.findFirst({ where: and(eq(calls.id, id), eq(calls.userId, userId)) })
  }

  async finish(userId: string, id: string, input: FinishCallInput) {
    const [call] = await this.db.update(calls).set({
      endedAt: new Date(input.endedAt), durationSeconds: input.durationSeconds,
      recordingExpiresAt: input.recordingExpiresAt ? new Date(input.recordingExpiresAt) : null,
      messages: input.messages,
    }).where(and(eq(calls.id, id), eq(calls.userId, userId))).returning()
    return call
  }
}
