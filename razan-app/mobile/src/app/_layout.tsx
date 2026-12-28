import { Alexandria_400Regular } from '@expo-google-fonts/alexandria/400Regular';
import { Alexandria_500Medium } from '@expo-google-fonts/alexandria/500Medium';
import { Alexandria_700Bold } from '@expo-google-fonts/alexandria/700Bold';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform, View } from 'react-native';
import { CatalogueProvider } from '@/lib/catalogue';
import { I18nProvider, useI18n } from '@/lib/i18n';
import { StoreProvider, useStore } from '@/lib/store';
import { color } from '@/lib/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

function App() {
  const { rtl } = useI18n();
  const { loaded } = useStore();
  const [fonts, fontError] = useFonts({ Alexandria_400Regular, Alexandria_500Medium, Alexandria_700Bold });
  const ready = loaded && (fonts || fontError !== null);
  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);
  if (!ready) return null;
  const direction = rtl ? 'rtl' : 'ltr';
  // The browser preview also needs `dir` to resolve start and end.
  const web = Platform.OS === 'web' ? { dir: direction } : {};
  return (
    <View {...web} style={{ flex: 1, direction }}>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false, animation: rtl ? 'slide_from_left' : 'slide_from_right', contentStyle: { backgroundColor: color.white, direction } }} />
    </View>
  );
}

export default function RootLayout() {
  return (
    <I18nProvider>
      <StoreProvider>
        <CatalogueProvider>
          <App />
        </CatalogueProvider>
      </StoreProvider>
    </I18nProvider>
  );
}
