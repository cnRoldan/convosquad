import type { RefObject } from 'react';
import type { ScrollView } from 'react-native';

// Native screens use React Native's RefreshControl.
export function useWebPullToRefresh(_scroll: RefObject<ScrollView | null>, _refresh: (() => void) | undefined, _refreshing: boolean) {}
