import { createContext, useContext } from 'react';

// Controls with their own horizontal behavior cancel navigation on touch start.
export const ClubSwipeExclusion = createContext<(() => void) | null>(null);
export const useClubSwipeExclusion = () => useContext(ClubSwipeExclusion);
