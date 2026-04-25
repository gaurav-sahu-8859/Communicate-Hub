type Listener = (event: PresenceEvent) => void;

export type PresenceEvent = {
  userId: string;
  online: boolean;
  lastSeenAt: Date | null;
};

class PresenceManager {
  private connectionCounts = new Map<string, number>();
  private lastSeen = new Map<string, Date>();
  private listeners = new Set<Listener>();

  isOnline(userId: string): boolean {
    return (this.connectionCounts.get(userId) ?? 0) > 0;
  }

  getLastSeen(userId: string): Date | null {
    return this.lastSeen.get(userId) ?? null;
  }

  getOnlineUserIds(): string[] {
    return Array.from(this.connectionCounts.entries())
      .filter(([, n]) => n > 0)
      .map(([id]) => id);
  }

  connect(userId: string): boolean {
    const prev = this.connectionCounts.get(userId) ?? 0;
    this.connectionCounts.set(userId, prev + 1);
    if (prev === 0) {
      this.emit({ userId, online: true, lastSeenAt: null });
      return true;
    }
    return false;
  }

  disconnect(userId: string): boolean {
    const prev = this.connectionCounts.get(userId) ?? 0;
    const next = Math.max(0, prev - 1);
    this.connectionCounts.set(userId, next);
    if (next === 0) {
      const now = new Date();
      this.lastSeen.set(userId, now);
      this.emit({ userId, online: false, lastSeenAt: now });
      return true;
    }
    return false;
  }

  on(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: PresenceEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // ignore listener errors
      }
    }
  }
}

export const presence = new PresenceManager();
