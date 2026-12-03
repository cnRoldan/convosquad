type NewClub = { created_by: string | null; created_at: string; trial_ends_at: string };
export function shouldStartClubGuide(club: NewClub, userId: string): boolean {
  // The server assigns a future deadline only to the club receiving the trial.
  // This includes replacements with less than one day left, without relying
  // on the device clock or currently visible memberships.
  return club.created_by === userId && Date.parse(club.trial_ends_at) > Date.parse(club.created_at);
}

export type FirstClubGuideStep = 'profile' | 'invite' | 'share' | 'call-up' | 'roster';
export type FirstClubGuideProgress = { profileLinked: boolean; invited: boolean; shareOpened: boolean; called: boolean; callUpDeferred?: boolean; rosterSeen: boolean };
export const firstClubGuideStepNumbers = { profile: 1, invite: 2, share: 3, 'call-up': 4, roster: 5 } as const;
export type OwnPlayerGuideState = 'unknown' | 'missing' | 'linked';

export function nextFirstClubGuideStep(progress: FirstClubGuideProgress | null | undefined, hasCurrentCallUp: boolean, ownPlayer: OwnPlayerGuideState): FirstClubGuideStep | null {
  if (!progress || progress.rosterSeen) return null;
  // Do not restart a guide already past this stage before the profile step was
  // introduced. For new guides, an unavailable roster is not proof of no ficha.
  if (!progress.profileLinked && !progress.invited && !progress.shareOpened && !progress.called && !progress.callUpDeferred && ownPlayer !== 'linked') {
    return ownPlayer === 'missing' ? 'profile' : null;
  }
  if (!progress.invited) return 'invite';
  if (!progress.shareOpened) return 'share';
  if (!progress.called && !progress.callUpDeferred && !hasCurrentCallUp) return 'call-up';
  return 'roster';
}
export const firstClubGuideKeys = (userId: string, clubId: string) => {
  const scope = `convosquad:first-club-guide:v1:${userId}:${clubId}`;
  return { status: scope, profile: `${scope}:profile`, invite: `${scope}:invite`, share: `${scope}:share`, 'call-up': `${scope}:call-up`, roster: `${scope}:roster` } as const;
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
