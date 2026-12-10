// Explicit entry must finish or fail before callers navigate. A passive refresh
// may be dropped, but cannot take ownership from an explicit entry.
export function createClubReloadOrder() {
  let version = 0;
  let explicit: number | null = null;
  return {
    begin(preferred: boolean) {
      if (!preferred && explicit !== null) return null;
      const ticket = ++version;
      if (preferred) explicit = ticket;
      return ticket;
    },
    isCurrent(ticket: number) {
      return ticket === version;
    },
    finish(ticket: number) {
      if (explicit === ticket) explicit = null;
    },
    invalidate() {
      version += 1;
      explicit = null;
    },
  };
}
