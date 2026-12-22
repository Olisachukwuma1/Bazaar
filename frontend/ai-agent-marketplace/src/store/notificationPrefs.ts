import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface NotificationPrefs {
  emailJobUpdates: boolean;
  emailBidUpdates: boolean;
  emailDisputes: boolean;
  pushJobUpdates: boolean;
  pushBidUpdates: boolean;
  pushDisputes: boolean;
  weeklyDigest: boolean;
}

export type NotificationPrefKey = keyof NotificationPrefs;

/** Categories a toast can belong to; gated by the matching push* preference. */
export type NotificationCategory = 'jobUpdates' | 'bidUpdates' | 'disputes';

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  emailJobUpdates: true,
  emailBidUpdates: true,
  emailDisputes: true,
  pushJobUpdates: true,
  pushBidUpdates: true,
  pushDisputes: true,
  weeklyDigest: false,
};

interface NotificationPrefsState {
  prefs: NotificationPrefs;
  setPref: (key: NotificationPrefKey, value: boolean) => void;
}

export const useNotificationPrefs = create<NotificationPrefsState>()(
  persist(
    (set) => ({
      prefs: DEFAULT_NOTIFICATION_PREFS,
      setPref: (key, value) =>
        set((state) => ({ prefs: { ...state.prefs, [key]: value } })),
    }),
    {
      name: 'bazaar-notification-prefs',
      // Fill in any keys added after a user's prefs were first persisted.
      merge: (persisted, current) => ({
        ...current,
        prefs: {
          ...DEFAULT_NOTIFICATION_PREFS,
          ...((persisted as Partial<NotificationPrefsState> | undefined)?.prefs ?? {}),
        },
      }),
    },
  ),
);

const PUSH_KEY: Record<NotificationCategory, NotificationPrefKey> = {
  jobUpdates: 'pushJobUpdates',
  bidUpdates: 'pushBidUpdates',
  disputes: 'pushDisputes',
};

/** Whether a toast in this category should be shown (uncategorised always is). */
export function isToastEnabled(category?: NotificationCategory): boolean {
  if (!category) return true;
  return useNotificationPrefs.getState().prefs[PUSH_KEY[category]];
}

export type NotificationKind = 'bid' | 'accepted' | 'deliverable' | 'dispute';

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  title: string;
  message?: string;
  /** Route the bell item links to when clicked. */
  href: string;
  /** ISO timestamp of the originating contract event. */
  createdAt: string;
  /** Address the notification belongs to (lowercased). */
  address?: string;
}

interface NotificationCentreState {
  notifications: AppNotification[];
  readIds: string[];
  setNotifications: (notifications: AppNotification[]) => void;
  markAsRead: (id: string) => void;
  markAllAsRead: () => void;
  unreadCount: () => number;
}

export const useNotificationCentre = create<NotificationCentreState>()(
  persist(
    (set, get) => ({
      notifications: [],
      readIds: [],
      setNotifications: (notifications) => set({ notifications }),
      markAsRead: (id) =>
        set((state) =>
          state.readIds.includes(id) ? state : { readIds: [...state.readIds, id] },
        ),
      markAllAsRead: () =>
        set((state) => ({
          readIds: Array.from(
            new Set([...state.readIds, ...state.notifications.map((n) => n.id)]),
          ),
        })),
      unreadCount: () => {
        const { notifications, readIds } = get();
        const read = new Set(readIds);
        return notifications.filter((n) => !read.has(n.id)).length;
      },
    }),
    {
      name: 'bazaar-notification-centre',
      // Fill in any keys added after a user's state was first persisted.
      merge: (persisted, current) => {
        const p = persisted as Partial<NotificationCentreState> | undefined;
        return {
          ...current,
          notifications: p?.notifications ?? [],
          readIds: p?.readIds ?? [],
        };
      },
    },
  ),
);
