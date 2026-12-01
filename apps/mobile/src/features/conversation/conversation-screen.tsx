import { requestRecordingPermissionsAsync, setAudioModeAsync, useAudioStream } from 'expo-audio'
import { File } from 'expo-file-system'
import { useEffect, useRef, useState, type ComponentRef } from 'react'
import { ActivityIndicator, Platform, Pressable, ScrollView, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { callsApi } from '../../lib/api'
import { useAuthStore } from '../auth/auth-store'
import { preserveCallSegment, removeExpiredCallRecordings } from '../calls/call-recordings'
import type { LearningProfile } from '../learning/learning-profile'
import { languageName } from '../learning/learning-profile'
import { useConversationStore, type ConversationPhase } from './conversation-store'

type Props = { profile: LearningProfile; modelUri: string | null; speechModelUri: string | null; onBack: () => void }

const END_OF_SPEECH_SILENCE_MS = 600
const MINIMUM_SPEECH_MS = 400
const SILENCE_CHECK_INTERVAL_MS = 100

export function ConversationScreen({ profile, modelUri, speechModelUri, onBack }: Props) {
  const scrollView = useRef<ComponentRef<typeof ScrollView>>(null)
  const [microphoneLevel, setMicrophoneLevel] = useState(0)
  const lastMeterUpdate = useRef(0)
  const speechStartedAt = useRef<number | null>(null)
  const lastSpeechAt = useRef(0)
  const { stream, isStreaming } = useAudioStream({
    sampleRate: 16_000, channels: 1, encoding: 'int16',
    onBuffer: (buffer) => {
      const now = Date.now()
      if (now - lastMeterUpdate.current < 200) return
      lastMeterUpdate.current = now
      const samples = new Int16Array(buffer.data)
      let peak = 0
      for (let index = 0; index < samples.length; index += 1) peak = Math.max(peak, Math.abs(samples[index] ?? 0))
      const level = Math.min(peak / 6000, 1)
      setMicrophoneLevel(level)
      if (level > 0.12) { speechStartedAt.current ??= now; lastSpeechAt.current = now }
    },
  })
  const [recordingSeconds, setRecordingSeconds] = useState(0)
  const recording = useRef(false)
  const stopping = useRef(false)
  const starting = useRef(false)
  const screenActive = useRef(true)
  const greetingPlayed = useRef(false)
  const callStartedAt = useRef(Date.now())
  const remoteCallId = useRef<string | null>(null)
  const remoteCallPromise = useRef<Promise<string | null>>(Promise.resolve(null))
  const accessToken = useAuthStore((state) => state.accessToken)
  const { messages, phase, error, start, beginListening, processRecording, processDemoTurn, replayLastTutor, replayCorrection, reportError, stopSpeaking, cancelActiveTurn } = useConversationStore()
  const demoMode = Platform.OS === 'web' || !modelUri || !speechModelUri
  const latestTutor = [...messages].reverse().find((message) => message.role === 'tutor')

  useEffect(() => {
    callStartedAt.current = Date.now()
    removeExpiredCallRecordings()
    if (accessToken) {
      remoteCallPromise.current = callsApi.create(accessToken, { language: profile.targetLanguage, level: profile.level, recordingEnabled: true })
        .then((call) => { remoteCallId.current = call.id; return call.id })
        .catch(() => null)
    }
    const created = start(profile)
    if (!created && useConversationStore.getState().messages.length > 1) return
    const timer = setTimeout(() => {
      if (greetingPlayed.current) return
      greetingPlayed.current = true
      void replayLastTutor(profile)
    }, 450)
    return () => clearTimeout(timer)
  }, [profile, replayLastTutor, start, accessToken])

  useEffect(() => {
    if (phase !== 'listening') { setRecordingSeconds(0); return }
    const timer = setInterval(() => setRecordingSeconds((value) => value + 1), 1_000)
    return () => clearInterval(timer)
  }, [phase])

  useEffect(() => {
    screenActive.current = true
    return () => {
      screenActive.current = false
      starting.current = false
      if (recording.current) stream.stop()
      recording.current = false
      void restorePlaybackAudioMode()
      void cancelActiveTurn()
    }
  }, [cancelActiveTurn, stream])

  const startRecording = async () => {
    if ((phase !== 'idle' && phase !== 'error') || starting.current) return
    starting.current = true
    try {
      if (demoMode) { await beginListening(); return }
      const permission = await requestRecordingPermissionsAsync()
      if (!permission.granted) { reportError('Permita o acesso ao microfone para conversar com o tutor.'); return }
      if (!screenActive.current) return
      await stopSpeaking()
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true, interruptionMode: 'doNotMix' })
      await stream.start()
      if (!screenActive.current) { stream.stop(); await restorePlaybackAudioMode(); return }
      await stream.startFileRecordingAsync({ format: 'wav', directory: 'cache' })
      recording.current = true
      speechStartedAt.current = null
      lastSpeechAt.current = Date.now()
      await beginListening()
    } catch {
      stream.stop(); recording.current = false; await restorePlaybackAudioMode()
      if (screenActive.current) reportError('Não foi possível iniciar o microfone. Verifique a permissão e tente novamente.')
    } finally { starting.current = false }
  }

  const finishRecording = async () => {
    if (phase !== 'listening' || stopping.current) return
    stopping.current = true
    if (demoMode) {
      try { await processDemoTurn(profile) } finally { stopping.current = false }
      return
    }
    try {
      const result = await stream.stopFileRecordingAsync()
      stream.stop(); recording.current = false; await restorePlaybackAudioMode()
      if (!screenActive.current) { deleteRecording(result.uri); return }
      if (result.duration < 0.7) { deleteRecording(result.uri); reportError('Fale por pelo menos um segundo antes de enviar.'); return }
      await preserveCallSegment(result.uri, remoteCallId.current ?? `local-${callStartedAt.current}`).catch(() => {})
      stopping.current = false
      await processRecording(result.uri, profile, modelUri!, speechModelUri!)
    } catch {
      stream.stop(); recording.current = false; await restorePlaybackAudioMode()
      if (screenActive.current) reportError('A gravação foi interrompida. Toque no microfone para tentar novamente.')
    } finally { stopping.current = false }
  }

  useEffect(() => {
    if (demoMode || phase !== 'listening' || !speechStartedAt.current) return
    const timer = setInterval(() => {
      if (speechStartedAt.current && Date.now() - lastSpeechAt.current > END_OF_SPEECH_SILENCE_MS && Date.now() - speechStartedAt.current > MINIMUM_SPEECH_MS) void finishRecording()
    }, SILENCE_CHECK_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [demoMode, phase])

  useEffect(() => {
    if (demoMode || phase !== 'idle' || !greetingPlayed.current || !screenActive.current) return
    const timer = setTimeout(() => void startRecording(), 450)
    return () => clearTimeout(timer)
  }, [demoMode, phase])

  useEffect(() => { if (phase === 'listening' && recordingSeconds >= 30) void finishRecording() }, [phase, recordingSeconds])

  useEffect(() => {
    if (phase !== 'listening' || demoMode || isStreaming) return
    const timer = setTimeout(() => {
      if (!screenActive.current || !recording.current || stream.isStreaming) return
      recording.current = false
      void restorePlaybackAudioMode()
      reportError('O microfone foi interrompido pelo sistema. Toque para tentar novamente.')
    }, 750)
    return () => clearTimeout(timer)
  }, [demoMode, isStreaming, phase, reportError, stream])

  const leaveConversation = async () => {
    screenActive.current = false; starting.current = false
    if (recording.current) { stream.stop(); recording.current = false }
    await restorePlaybackAudioMode(); await cancelActiveTurn()
    const endedAt = new Date()
    const callId = remoteCallId.current ?? await remoteCallPromise.current
    if (accessToken && callId) await callsApi.finish(accessToken, callId, {
      endedAt: endedAt.toISOString(),
      durationSeconds: Math.max(0, Math.round((endedAt.getTime() - callStartedAt.current) / 1000)),
      recordingExpiresAt: new Date(endedAt.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      messages: useConversationStore.getState().messages.map((message) => ({ role: message.role, content: message.content, occurredAt: endedAt.toISOString() })),
    }).catch(() => {})
    onBack()
  }

  const phaseCopy = copyForPhase(phase, recordingSeconds, demoMode)
  const busy = phase === 'transcribing' || phase === 'thinking' || phase === 'speaking'
  const canPressMainAction = phase === 'idle' || phase === 'error' || phase === 'listening'
  const mainActionLabel = phase === 'listening' ? 'Enviar fala' : phase === 'error' ? 'Tentar novamente' : 'Começar a falar'
  const mainActionHint = phase === 'listening' ? `${formatDuration(recordingSeconds)} · toque quando terminar` : busy ? phaseCopy.subtitle : 'Fale com calma — não precisa preparar a frase perfeita.'

  return <SafeAreaView className="flex-1 bg-cream">
    <View className="flex-row items-center border-b border-ink/10 bg-cream px-5 py-3">
      <Pressable accessibilityRole="button" accessibilityLabel="Sair da conversa" className="h-11 flex-row items-center justify-center rounded-full bg-white px-4" onPress={() => void leaveConversation()}><Text className="text-sm font-bold text-ink">‹  Sair</Text></Pressable>
      <View className="ml-3 flex-1"><Text className="text-xs font-semibold uppercase tracking-widest text-sage">Ligação em andamento</Text><Text className="mt-0.5 text-lg font-bold text-ink">{languageName(profile.targetLanguage)} com Parlo</Text></View>
      <View className={`rounded-full px-3 py-1.5 ${demoMode ? 'bg-coral/10' : 'bg-sage/10'}`}><Text className={`text-xs font-semibold ${demoMode ? 'text-coral' : 'text-sage'}`}>{demoMode ? 'Demo' : '● Ao vivo'}</Text></View>
    </View>

    <ScrollView ref={scrollView} className="flex-1" contentContainerClassName="grow px-5 pb-8 pt-4" showsVerticalScrollIndicator={false} onContentSizeChange={() => scrollView.current?.scrollToEnd({ animated: true })}>
      {demoMode && <View className="mb-4 rounded-2xl border border-coral/20 bg-coral/10 px-4 py-3"><Text className="text-sm leading-5 text-ink/70">Modo demonstração: toque para simular cada fala. No aplicativo, o Parlo escuta e responde automaticamente.</Text></View>}
      <View className="mb-5 flex-row items-center rounded-3xl bg-ink px-4 py-3">
        <VoiceOrb phase={phase} />
        <View className="ml-3 flex-1"><Text className="text-base font-bold text-white">{phaseCopy.title}</Text><Text className="mt-0.5 text-xs leading-4 text-white/60">{phaseCopy.subtitle}</Text></View>
        {busy && <ActivityIndicator color="#FFFFFF" />}
      </View>

      <View className="gap-4">
        {messages.map((message) => <View key={message.id} className={message.role === 'learner' ? 'items-end' : 'items-start'}>
          <Text className="mb-1.5 px-1 text-xs font-semibold text-ink/40">{message.role === 'learner' ? 'Você' : 'Parlo'}</Text>
          <View className={`max-w-[88%] rounded-3xl px-5 py-4 ${message.role === 'learner' ? 'rounded-br-md bg-sage' : 'rounded-bl-md bg-white'}`}>
            <Text className={`text-base leading-6 ${message.role === 'learner' ? 'text-white' : 'text-ink'}`}>{message.content}</Text>
            {message.role === 'tutor' && message.feedback?.corrected ? <View className="mt-4 border-t border-ink/10 pt-3">
              <Text className="text-xs font-bold uppercase tracking-wider text-coral">Forma mais natural</Text>
              {message.feedback.original ? <Text className="mt-2 text-sm text-ink/40 line-through">{message.feedback.original}</Text> : null}
              <Text className="mt-1 text-base font-bold text-ink">{message.feedback.corrected}</Text>
              {message.feedback.explanationPtBr ? <Text className="mt-1 text-sm leading-5 text-ink/55">{message.feedback.explanationPtBr}</Text> : null}
              {message.id === latestTutor?.id && <Pressable className="mt-2 self-start py-1" disabled={phase !== 'idle'} onPress={() => void replayCorrection(profile)}><Text className={phase === 'idle' ? 'text-sm font-semibold text-coral' : 'text-sm font-semibold text-ink/25'}>Ouvir correção</Text></Pressable>}
            </View> : null}
          </View>
          {message.role === 'tutor' && message.id === latestTutor?.id && <Pressable className="mt-1 px-2 py-2" accessibilityLabel="Ouvir resposta novamente" disabled={phase !== 'idle'} onPress={() => void replayLastTutor(profile)}><Text className={phase === 'idle' ? 'text-xs font-semibold text-sage' : 'text-xs font-semibold text-ink/25'}>Ouvir novamente</Text></Pressable>}
        </View>)}
        {error && <View className="rounded-2xl border border-coral/20 bg-coral/10 px-4 py-3"><Text className="text-center text-sm leading-5 text-coral">{error}</Text></View>}
      </View>
    </ScrollView>

    <View className="items-center border-t border-ink/10 bg-white px-5 pb-5 pt-4">
      {phase === 'listening' && !demoMode && <View className="mb-3 h-1.5 w-full overflow-hidden rounded-full bg-ink/10"><View className="h-1.5 rounded-full bg-coral" style={{ width: `${Math.max(8, Math.round(microphoneLevel * 100))}%` }} /></View>}
      <Pressable accessibilityRole="button" accessibilityLabel={mainActionLabel} className={`min-h-16 w-full flex-row items-center justify-center rounded-2xl disabled:opacity-30 ${phase === 'listening' ? 'bg-coral' : 'bg-ink'}`} disabled={!canPressMainAction} onPress={() => void (phase === 'listening' ? finishRecording() : startRecording())}>
        <View className="mr-3 h-9 w-9 items-center justify-center rounded-full bg-white/15"><Text className="text-lg text-white">{phase === 'listening' ? '↑' : '●'}</Text></View><Text className="text-base font-bold text-white">{mainActionLabel}</Text>
      </Pressable>
      <Text className="mt-3 text-center text-xs leading-4 text-ink/50">{!demoMode && phase === 'listening' ? 'Pode falar — o Parlo responde quando você fizer uma pausa.' : mainActionHint}</Text>
      {phase === 'speaking' && <Pressable className="mt-2 py-1" onPress={() => void stopSpeaking()}><Text className="text-sm font-semibold text-coral">Interromper voz</Text></Pressable>}
    </View>
  </SafeAreaView>
}

function VoiceOrb({ phase }: { phase: ConversationPhase }) {
  const active = phase === 'listening' || phase === 'speaking'
  return <View className={`h-12 w-12 items-center justify-center rounded-full ${active ? 'bg-coral' : 'bg-sage'}`}>
    {phase === 'listening' ? <View className="h-6 flex-row items-center gap-1">{[9, 18, 13, 21, 10].map((height, index) => <View key={index} className="w-1 rounded-full bg-white" style={{ height }} />)}</View> : <Text className="text-lg font-bold text-white">{phase === 'speaking' ? '››' : 'P'}</Text>}
  </View>
}

function copyForPhase(phase: ConversationPhase, seconds: number, demoMode: boolean) {
  return {
    idle: { title: 'Sua vez', subtitle: 'Continue a conversa do seu jeito.' },
    listening: { title: `Ouvindo · ${formatDuration(seconds)}`, subtitle: demoMode ? 'Fale e envie para continuar a demonstração.' : 'Estou acompanhando você.' },
    transcribing: { title: 'Entendendo sua fala', subtitle: 'Transcrevendo no seu aparelho…' },
    thinking: { title: 'Parlo está pensando', subtitle: 'Preparando uma resposta ao que você disse…' },
    speaking: { title: 'Parlo está falando', subtitle: 'Ouça a resposta e continue quando quiser.' },
    error: { title: 'Vamos tentar novamente', subtitle: 'Fale uma frase curta, perto do aparelho.' },
  }[phase]
}

function formatDuration(seconds: number) { return `0:${seconds.toString().padStart(2, '0')}` }

async function restorePlaybackAudioMode() {
  try { await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }) } catch { /* A sessão já pode ter sido liberada. */ }
}

function deleteRecording(uri: string) {
  try { const file = new File(uri); if (file.exists) file.delete() } catch { /* O cache também é limpo pelo sistema. */ }
}
