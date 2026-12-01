import { Pressable, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { languageName, type LearningProfile } from '../learning/learning-profile'

export function CallHomeScreen({ profile, onCall, onHistory, onLogout }: { profile: LearningProfile; onCall: () => void; onHistory: () => void; onLogout: () => void }) {
  return <SafeAreaView className="flex-1 bg-cream px-6">
    <View className="flex-row items-center justify-between pt-5"><View><Text className="text-sm font-semibold uppercase tracking-widest text-sage">Parlo</Text><Text className="mt-1 text-3xl font-bold text-ink">Vamos conversar?</Text></View><Pressable className="h-12 w-12 items-center justify-center rounded-full bg-white" onPress={onHistory}><Text className="text-xl">◷</Text></Pressable></View>
    <View className="flex-1 items-center justify-center"><View className="h-48 w-48 items-center justify-center rounded-full bg-sage/10"><View className="h-36 w-36 items-center justify-center rounded-full bg-sage/20"><View className="h-24 w-24 items-center justify-center rounded-full bg-sage"><Text className="text-4xl font-bold text-white">P</Text></View></View></View><Text className="mt-8 text-center text-2xl font-bold text-ink">Pratique {languageName(profile.targetLanguage)} em tempo real</Text><Text className="mt-3 max-w-sm text-center text-base leading-6 text-ink/55">Uma conversa natural, privada e processada no seu aparelho. Fale sem precisar tocar para enviar.</Text></View>
    <Pressable className="mb-4 min-h-16 flex-row items-center justify-center rounded-3xl bg-ink" onPress={onCall}><View className="mr-3 h-10 w-10 items-center justify-center rounded-full bg-sage"><Text className="text-xl text-white">●</Text></View><Text className="text-lg font-bold text-white">Iniciar ligação</Text></Pressable>
    <Pressable className="mb-4 items-center py-3" onPress={onHistory}><Text className="font-semibold text-sage">Ver histórico de ligações</Text></Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel="Sair da conta" className="mb-5 items-center py-3" onPress={onLogout}><Text className="font-semibold text-coral">Sair da conta</Text></Pressable>
  </SafeAreaView>
}
