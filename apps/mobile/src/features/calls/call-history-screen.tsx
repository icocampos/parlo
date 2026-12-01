import type { CallDetail, CallSummary } from '@parlo/shared'
import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { callsApi } from '../../lib/api'
import { useAuthStore } from '../auth/auth-store'
import { languageName, type LearningProfile } from '../learning/learning-profile'

export function CallHistoryScreen({ profile, onBack }: { profile: LearningProfile; onBack: () => void }) {
  const token = useAuthStore((state) => state.accessToken)
  const [calls, setCalls] = useState<CallSummary[]>([])
  const [selected, setSelected] = useState<CallDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    if (!token) return
    setError(null)
    try { setCalls(await callsApi.list(token)) } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível carregar o histórico.') } finally { setLoading(false) }
  }, [token])
  useEffect(() => { void load() }, [load])
  const open = async (call: CallSummary) => {
    if (!token) return
    setLoading(true)
    try { setSelected(await callsApi.get(token, call.id)) } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível abrir a chamada.') } finally { setLoading(false) }
  }
  if (selected) return <CallDetailScreen call={selected} onBack={() => setSelected(null)} />
  return <SafeAreaView className="flex-1 bg-cream">
    <View className="flex-row items-center px-5 py-4"><BackButton onPress={onBack} /><View className="ml-3"><Text className="text-2xl font-bold text-ink">Histórico</Text><Text className="text-sm text-ink/50">Suas conversas com o Parlo</Text></View></View>
    <ScrollView className="flex-1" contentContainerClassName="px-5 pb-8" refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}>
      {error && <Text className="mb-4 rounded-2xl bg-coral/10 p-4 text-coral">{error}</Text>}
      {!loading && calls.length === 0 && <View className="mt-20 items-center"><Text className="text-4xl">◷</Text><Text className="mt-4 text-xl font-bold text-ink">Nenhuma ligação ainda</Text><Text className="mt-2 text-center text-ink/50">Sua próxima conversa em {languageName(profile.targetLanguage)} aparecerá aqui.</Text></View>}
      {calls.map((call) => <Pressable key={call.id} className="mb-3 rounded-3xl bg-white p-5" onPress={() => void open(call)}><View className="flex-row items-center justify-between"><Text className="font-bold text-ink">{languageName(call.language as LearningProfile['targetLanguage'])}</Text><Text className="text-sm text-ink/40">{formatDate(call.startedAt)}</Text></View><Text className="mt-2 text-sm text-ink/55" numberOfLines={2}>{call.preview ?? 'Ligação iniciada'}</Text><View className="mt-4 flex-row gap-4"><Text className="text-xs font-semibold text-sage">{formatDuration(call.durationSeconds)}</Text><Text className="text-xs text-ink/40">{call.messageCount} falas</Text>{call.recordingEnabled && <Text className="text-xs text-coral">● gravada</Text>}</View></Pressable>)}
    </ScrollView>
  </SafeAreaView>
}

function CallDetailScreen({ call, onBack }: { call: CallDetail; onBack: () => void }) {
  return <SafeAreaView className="flex-1 bg-cream"><View className="flex-row items-center px-5 py-4"><BackButton onPress={onBack} /><View className="ml-3"><Text className="text-xl font-bold text-ink">Conversa de {formatDate(call.startedAt)}</Text><Text className="text-sm text-ink/50">{formatDuration(call.durationSeconds)} · {call.messageCount} falas</Text></View></View><ScrollView contentContainerClassName="px-5 pb-8"><View className="mb-5 rounded-3xl bg-ink p-5"><Text className="font-bold text-white">Resumo da ligação</Text><Text className="mt-2 text-sm leading-5 text-white/60">A transcrição fica disponível na sua conta. {call.recordingEnabled ? `Os áudios locais expiram ${call.recordingExpiresAt ? formatDate(call.recordingExpiresAt) : 'automaticamente'}.` : 'A gravação de áudio estava desativada.'}</Text></View>{call.messages.map((message, index) => <View key={`${message.occurredAt}-${index}`} className={`mb-3 ${message.role === 'learner' ? 'items-end' : 'items-start'}`}><Text className="mb-1 px-1 text-xs text-ink/40">{message.role === 'learner' ? 'Você' : 'Parlo'}</Text><View className={`max-w-[88%] rounded-3xl px-5 py-4 ${message.role === 'learner' ? 'bg-sage' : 'bg-white'}`}><Text className={message.role === 'learner' ? 'text-white' : 'text-ink'}>{message.content}</Text></View></View>)}</ScrollView></SafeAreaView>
}

function BackButton({ onPress }: { onPress: () => void }) { return <Pressable className="h-11 w-11 items-center justify-center rounded-full bg-white" onPress={onPress}><Text className="text-2xl text-ink">‹</Text></Pressable> }
function formatDuration(value: number) { const minutes = Math.floor(value / 60); return `${minutes}:${String(value % 60).padStart(2, '0')}` }
function formatDate(value: string) { return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(value)) }
