import { createCallSchema, finishCallSchema, type CallDetail, type CallSummary } from '@parlo/shared'
import type { FastifyPluginAsync } from 'fastify'
import type { Database } from '../../shared/database/client.js'
import { AppError } from '../../shared/errors/app-error.js'
import { CallRepository } from './call.repository.js'

export const callRoutes: FastifyPluginAsync<{ db?: Database | undefined }> = async (app, options) => {
  if (!options.db) {
    app.all('/*', async () => { throw new AppError('Banco de dados não configurado', 503, 'DATABASE_NOT_CONFIGURED') })
    return
  }
  const repository = new CallRepository(options.db)
  app.addHook('onRequest', app.authenticate)

  app.post('/', async (request, reply) => {
    const input = createCallSchema.parse(request.body)
    return reply.status(201).send(toDetail(await repository.create(request.user.sub, input.language, input.level, input.recordingEnabled)))
  })
  app.get('/', async (request) => (await repository.list(request.user.sub)).map(toSummary))
  app.get('/:id', async (request) => {
    const call = await repository.find(request.user.sub, (request.params as { id: string }).id)
    if (!call) throw new AppError('Chamada não encontrada', 404, 'CALL_NOT_FOUND')
    return toDetail(call)
  })
  app.put('/:id/finish', async (request) => {
    const input = finishCallSchema.parse(request.body)
    const call = await repository.finish(request.user.sub, (request.params as { id: string }).id, input)
    if (!call) throw new AppError('Chamada não encontrada', 404, 'CALL_NOT_FOUND')
    return toDetail(call)
  })
}

type StoredCall = Awaited<ReturnType<CallRepository['create']>>
function toSummary(call: StoredCall): CallSummary {
  const messages = call.messages ?? []
  return { id: call.id, language: call.language, level: call.level, startedAt: call.startedAt.toISOString(), endedAt: call.endedAt?.toISOString() ?? null, durationSeconds: call.durationSeconds, recordingEnabled: call.recordingEnabled, recordingExpiresAt: call.recordingExpiresAt?.toISOString() ?? null, messageCount: messages.length, preview: messages.at(-1)?.content ?? null }
}
function toDetail(call: StoredCall): CallDetail { return { ...toSummary(call), messages: call.messages ?? [] } }
