import type { ColorValue } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

// Lucide icons (ISC license): https://lucide.dev/license
export function NavigationIcon({ name, color, size = 24 }: { name: 'house' | 'shirt' | 'user-round-check' | 'trophy' | 'medal' | 'sparkles' | 'menu'; color: ColorValue; size?: number }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" accessible={false}>
    {name === 'menu' ? <Path d="M4 6h16M4 12h16M4 18h16" /> : null}
    {name === 'sparkles' ? <Path d="M9.937 15.5A2 2 0 0 0 8.5 14.063L2 12l6.5-2.063A2 2 0 0 0 9.937 8.5L12 2l2.063 6.5A2 2 0 0 0 15.5 9.937L22 12l-6.5 2.063a2 2 0 0 0-1.437 1.437L12 22zM5 3v4M3 5h4M19 17v4M17 19h4" /> : null}
    {name === 'trophy' ? <><Path d="M8 3h8v5a4 4 0 0 1-8 0V3Z" /><Path d="M8 5H4v2a4 4 0 0 0 4 4M16 5h4v2a4 4 0 0 1-4 4M12 12v6M8 21h8M10 18h4v3h-4z" /></> : null}
    {name === 'medal' ? <><Path d="m7 3 5 7 5-7M2 3h5m10 0h5l-4.5 6.5M2 3l4.5 6.5" /><Circle cx={12} cy={15} r={6} /></> : null}
    {name === 'house' ? <><Path d="m3 10 9-7 9 7v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><Path d="M9 21v-8h6v8" /></> : null}
    {name === 'shirt' ? <Path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a1 1 0 0 0-.57 1.28l1.58 3.95a1 1 0 0 0 1.28.56L8 8.5V21a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V8.5l2.09.75a1 1 0 0 0 1.28-.56l1.58-3.95a1 1 0 0 0-.57-1.28Z" /> : null}
    {name === 'user-round-check' ? <><Path d="M2 21a8 8 0 0 1 13.3-6M16 19l2 2 4-4" /><Circle cx={10} cy={8} r={5} /></> : null}
  </Svg>;
}
