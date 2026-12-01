import { Directory, File, Paths } from 'expo-file-system'
import { Platform } from 'react-native'

const retentionMilliseconds = 7 * 24 * 60 * 60 * 1000

export async function preserveCallSegment(uri: string, callId: string) {
  if (Platform.OS === 'web') return
  const directory = new Directory(Paths.document, 'call-recordings', callId)
  if (!directory.exists) directory.create({ intermediates: true, idempotent: true })
  const source = new File(uri)
  const destination = new File(directory, `${Date.now()}.wav`)
  await source.copy(destination)
}

export function removeExpiredCallRecordings() {
  if (Platform.OS === 'web') return
  try {
    const root = new Directory(Paths.document, 'call-recordings')
    if (!root.exists) return
    const cutoff = Date.now() - retentionMilliseconds
    for (const callDirectory of root.list()) {
      if (!(callDirectory instanceof Directory)) continue
      const files = callDirectory.list().filter((entry): entry is File => entry instanceof File)
      for (const file of files) if ((file.modificationTime ?? 0) < cutoff) file.delete()
      if (callDirectory.list().length === 0) callDirectory.delete()
    }
  } catch { /* A limpeza será tentada novamente na próxima ligação. */ }
}
