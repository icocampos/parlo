import * as Speech from 'expo-speech'
import type { TargetLanguage } from '../learning/learning-profile'

const speechLocales: Record<TargetLanguage, string> = {
  en: 'en-US',
  es: 'es-ES',
  fr: 'fr-FR',
  de: 'de-DE',
  it: 'it-IT',
}

export async function speakTutorText(text: string, language: TargetLanguage) {
  const content = speechOnlyText(text)
  if (!content) return

  await Speech.stop()
  const locale = speechLocales[language]
  const voice = await findVoice(locale)

  await new Promise<void>((resolve, reject) => {
    let settled = false
    let watchdog: ReturnType<typeof setTimeout> | undefined
    const finish = (error?: Error) => {
      if (settled) return
      settled = true
      if (watchdog) clearTimeout(watchdog)
      if (error) reject(error)
      else resolve()
    }

    watchdog = setTimeout(() => {
      void Speech.stop()
      finish(new Error('A síntese de voz não respondeu.'))
    }, 45_000)

    Speech.speak(content, {
      language: locale,
      voice,
      rate: 0.96,
      pitch: 1,
      onDone: () => finish(),
      onStopped: () => finish(),
      onError: (error) => finish(error),
    })
  })
}

/** Final safety boundary: text-to-speech must never narrate a serialized model response. */
export function speechOnlyText(value: string) {
  let text = value.trim()
  if (!text) return ''

  const jsonReply = text.match(/["']spokenReply["']\s*:\s*"((?:\\.|[^"\\])*)"/i)?.[1]
  if (jsonReply !== undefined) {
    try { text = JSON.parse(`"${jsonReply}"`) as string } catch { text = jsonReply }
  } else {
    const replyHeader = /^(?:#{1,6}\s*)?(?:spoken\s*reply|spokenReply|reply|tutor(?:\s*reply)?|resposta(?:\s*(?:falada|do tutor))?)\s*[:\-]\s*/gim
    const match = replyHeader.exec(text)
    if (match) {
      const reply = text.slice(match.index + match[0].length)
      const nextField = reply.search(/\n\s*(?:#{1,6}\s*)?(?:original|corrected|correction|corrigido|corre[cç][aã]o|explanation(?:PtBr)?|explica[cç][aã]o|feedback)\s*[:\-]/i)
      text = nextField >= 0 ? reply.slice(0, nextField) : reply
    }
  }

  return text
    .replace(/```(?:json)?|```/gi, ' ')
    .replace(/[{}\[\]()`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export async function stopTutorSpeech() {
  await Speech.stop()
}

async function findVoice(locale: string) {
  const voices = await Speech.getAvailableVoicesAsync()
  const matching = voices.filter((voice) => voice.language.toLowerCase().startsWith(locale.slice(0, 2).toLowerCase()))
  const localMatching = matching.filter((voice) => !('localService' in voice) || voice.localService)
  const ranked = [...localMatching].sort((a, b) => {
    const score = (voice: typeof a) => (voice.quality === Speech.VoiceQuality.Enhanced ? 4 : 0) + (voice.language.toLowerCase() === locale.toLowerCase() ? 2 : 0)
    return score(b) - score(a)
  })
  const selected = ranked[0] ?? matching[0]
  if (!selected) throw new Error(`Nenhuma voz instalada para ${locale}.`)
  return selected.identifier
}
