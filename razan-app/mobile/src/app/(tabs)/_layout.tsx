import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { useStore } from '@/lib/store';
import type { Key } from '@/lib/strings';
import { color, font } from '@/lib/theme';

const tabs: { name: string; label: Key; icon: IconName; active: IconName }[] = [
  { name: 'index', label: 'home', icon: 'home-outline', active: 'home' },
  { name: 'shop', label: 'shop', icon: 'grid-outline', active: 'grid' },
  { name: 'cart', label: 'cart', icon: 'cart-outline', active: 'cart' },
  { name: 'orders', label: 'orders', icon: 'cube-outline', active: 'cube' },
  { name: 'more', label: 'more', icon: 'menu-outline', active: 'menu' },
];

export default function TabLayout() {
  const { t, rtl } = useI18n();
  const { count } = useStore();
  const { bottom } = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: color.navy,
        tabBarInactiveTintColor: color.muted,
        tabBarLabelStyle: { fontFamily: font.medium, fontSize: 11, lineHeight: 18 },
        tabBarStyle: { height: 62 + bottom, paddingTop: 4, borderTopColor: color.line, direction: rtl ? 'rtl' : 'ltr' },
        tabBarBadgeStyle: { backgroundColor: color.copper, color: color.navy, fontFamily: font.medium, fontSize: 11 },
        sceneStyle: { backgroundColor: color.white, direction: rtl ? 'rtl' : 'ltr' },
      }}
    >
      {tabs.map((tab) => (
        <Tabs.Screen
          key={tab.name} name={tab.name}
          options={{
            title: t(tab.label),
            tabBarIcon: ({ focused }) => <Icon name={focused ? tab.active : tab.icon} tone={focused ? 'navy' : 'muted'} size={23} />,
            tabBarBadge: tab.name === 'cart' && count ? (count > 99 ? '99+' : count) : undefined,
          }}
        />
      ))}
    </Tabs>
  );
}
