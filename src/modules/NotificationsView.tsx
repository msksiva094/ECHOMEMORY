import React, { useMemo, useState } from 'react';
import { ArrowUpRight, Bell, Check, CheckCheck, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { parseFriendlyError } from '../lib/firebase';
import { deleteNotification, markNotificationRead } from '../lib/orgService';
import { formatDateTime, type NavModuleId, type NotificationItem } from '../types/models';

export function NotificationsView() {
  const { activeOrg, notifications, navigateToEntity, pushToast } = useApp();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');

  const filtered = useMemo(() => {
    if (filter === 'unread') return notifications.filter((n) => !n.read);
    return notifications;
  }, [notifications, filter]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const handleMarkRead = async (n: NotificationItem) => {
    if (!activeOrg || n.read) return;
    try {
      await markNotificationRead(activeOrg.id, n.id);
    } catch (err) {
      pushToast('error', parseFriendlyError(err));
    }
  };

  const handleMarkAllRead = async () => {
    if (!activeOrg) return;
    try {
      await Promise.all(
        notifications.filter((n) => !n.read).map((n) => markNotificationRead(activeOrg.id, n.id)),
      );
      pushToast('success', 'All notifications marked as read.');
    } catch (err) {
      pushToast('error', parseFriendlyError(err));
    }
  };

  const handleDelete = async (id: string) => {
    if (!activeOrg) return;
    try {
      await deleteNotification(activeOrg.id, id);
    } catch (err) {
      pushToast('error', parseFriendlyError(err));
    }
  };

  const handleOpen = (n: NotificationItem) => {
    void handleMarkRead(n);
    const map: Record<string, NavModuleId> = {
      conflict: 'conflicts',
      decision: 'decisions',
      document: 'documents',
      memory: 'memory',
      project: 'projects',
      member: 'users',
    };
    const mod = map[n.entityType];
    if (mod) navigateToEntity(mod, n.entityId || null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">Notifications</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Alerts for detected knowledge conflicts, decision assignments, and team changes.
          </p>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            onClick={() => void handleMarkAllRead()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg whitespace-nowrap"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            Mark all read ({unreadCount})
          </button>
        )}
      </div>

      <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg w-fit">
        {(['all', 'unread'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setFilter(tab)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors ${
              filter === tab
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center">
            <Bell className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-1">All caught up</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {filter === 'unread' ? 'You have no unread notifications.' : 'No notifications received yet.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {filtered.map((n) => (
              <div
                key={n.id}
                className={`p-5 flex items-start justify-between gap-4 transition-colors ${
                  n.read ? '' : 'bg-indigo-50/40 dark:bg-indigo-950/20'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="capitalize font-medium text-indigo-600 dark:text-indigo-400">{n.type}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{formatDateTime(n.createdAt)}</span>
                    {!n.read && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-slate-900 dark:text-white">Unread</span>
                      </>
                    )}
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white mt-1">{n.title}</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">{n.message}</p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {n.entityId && (
                    <button
                      type="button"
                      onClick={() => handleOpen(n)}
                      title="Open record"
                      className="p-1.5 rounded-md text-slate-500 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <ArrowUpRight className="w-4 h-4" />
                    </button>
                  )}
                  {!n.read && (
                    <button
                      type="button"
                      onClick={() => void handleMarkRead(n)}
                      title="Mark read"
                      className="p-1.5 rounded-md text-slate-500 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Check className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleDelete(n.id)}
                    title="Dismiss"
                    className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
