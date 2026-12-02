import { useLocalSearchParams } from 'expo-router';
import type { Href } from 'expo-router';

const pickerRoutes = [
  '/clubs', '/create-club', '/search-clubs', '/my-requests', '/notifications',
  '/change-ea-id', '/change-password', '/delete-account', '/privacy',
  '/invite', '/complete-player',
] as const;
type PickerRoute = typeof pickerRoutes[number];

export function useClubPickerFlow() {
  const { picker } = useLocalSearchParams<{ picker?: string }>();
  return picker === '1';
}

export function clubPickerHref(pathname: PickerRoute, fromPicker = true): Href {
  return fromPicker ? { pathname, params: { picker: '1' } } : pathname;
}

export function isClubPickerScreen(segment: string | undefined) {
  return pickerRoutes.some(path => path === `/${segment}`);
}
