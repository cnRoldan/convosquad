const dayMs = 24 * 60 * 60 * 1000;

type NewClub = { created_by: string | null; created_at: string; trial_ends_at: string };
export function isFirstCreatedClub(club: NewClub, userId: string): boolean {
  // create_club atomically claims the one-time trial for the first club this
  // account creates. Subsequent clubs get a same-instant expiry. Compare server
  // timestamps rather than the device clock or currently visible memberships.
  return club.created_by === userId && Date.parse(club.trial_ends_at) - Date.parse(club.created_at) > dayMs;
}

export type FirstClubGuideStep = 'invite' | 'share' | 'call-up' | 'roster';
export type FirstClubGuideProgress = { invited: boolean; shareOpened: boolean; called: boolean; callUpDeferred?: boolean; rosterSeen: boolean };
export const firstClubGuideStepNumbers = { invite: 1, share: 2, 'call-up': 3, roster: 4 } as const;

export function nextFirstClubGuideStep(progress: FirstClubGuideProgress | null | undefined, hasCurrentCallUp: boolean): FirstClubGuideStep | null {
  if (!progress || progress.rosterSeen) return null;
  if (!progress.invited) return 'invite';
  if (!progress.shareOpened) return 'share';
  if (!progress.called && !progress.callUpDeferred && !hasCurrentCallUp) return 'call-up';
  return 'roster';
}
export const firstClubGuideKeys = (userId: string, clubId: string) => {
  const scope = `convosquad:first-club-guide:v1:${userId}:${clubId}`;
  return { status: scope, invite: `${scope}:invite`, share: `${scope}:share`, 'call-up': `${scope}:call-up`, roster: `${scope}:roster` } as const;
};

export type GuideAnchor = { x: number; y: number; width: number; height: number };
type GuideInsets = { top: number; right: number; bottom: number; left: number };

export function placeCoachMark(anchor: GuideAnchor | null, screenWidth: number, screenHeight: number, insets: GuideInsets) {
  const minX = insets.left + 12;
  const maxX = screenWidth - insets.right - 12;
  const maxWidth = Math.max(1, maxX - minX);
  const roof = insets.top + 68;
  const floor = screenHeight - insets.bottom - 12;
  const availableHeight = Math.max(1, floor - roof);
  const useAnchor = anchor && Object.values(anchor).every(Number.isFinite) && anchor.width >= 180 && anchor.height >= 44 &&
    anchor.y >= roof && anchor.y + anchor.height <= floor &&
    Math.max(anchor.y - roof, floor - anchor.y - anchor.height) >= 104;
  const width = Math.min(maxWidth, useAnchor ? anchor.width : 420);
  const height = useAnchor ? anchor.height : 60;
  const x = useAnchor ? Math.max(minX, Math.min(anchor.x, maxX - width)) : (minX + maxX - width) / 2;
  const y = useAnchor ? anchor.y : roof + Math.max(0, (availableHeight - height) * 0.56);
  const above = y - roof;
  const below = floor - y - height;
  const tooltipAbove = above >= below;
  return { x, y, width, height, tooltipAbove, tooltipHeight: Math.max(44, (tooltipAbove ? above : below) - 16) };
}
