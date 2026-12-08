import React, { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { FIREBASE_PROJECT_ID } from '../firebase';
import type { Language } from '../i18n';
import type { SyncSummary } from '../utils/cloudSync';

interface CloudSyncButtonProps {
  user: User | null;
  authReady: boolean;
  isSyncing: boolean;
  syncError: string | null;
  lastSummary: SyncSummary | null;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onManualSync: () => Promise<void>;
  lang: Language;
}

export const CloudSyncButton: React.FC<CloudSyncButtonProps> = ({
  user,
  authReady,
  isSyncing,
  syncError,
  lastSummary,
  onSignIn,
  onSignOut,
  onManualSync,
  lang,
}) => {
  const loc = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  if (!authReady) {
    return null;
  }

  const isUnauthorizedDomain = Boolean(syncError && syncError.includes('unauthorized-domain'));
  const isNotConfigured = syncError === 'firebase/not-configured';
  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';

  return (
    <div ref={containerRef} className="relative shrink-0">
      {user ? (
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
            syncError
              ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
              : 'border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100/80'
          }`}
          title={user.email || ''}
        >
          <span className="w-5 h-5 rounded-full bg-emerald-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
            {(user.displayName || user.email || 'U').slice(0, 1).toUpperCase()}
          </span>
          <span className="hidden sm:inline">
            {isSyncing
              ? loc === 'uk'
                ? 'Синхронізація...'
                : 'Syncing...'
              : loc === 'uk'
                ? 'Хмара'
                : 'Cloud'}
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => {
            if (syncError) {
              setIsOpen(true);
            } else {
              void onSignIn();
            }
          }}
          disabled={isSyncing}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 hover:border-emerald-300 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          title={
            loc === 'uk'
              ? 'Увійти через Google для хмарної синхронізації між Vercel та іншими пристроями'
              : 'Sign in with Google for cloud sync across devices'
          }
        >
          <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.07 7.94-2.9l-3.88-3c-1.08.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.09A12 12 0 0 0 12 24z"
            />
            <path
              fill="#FBBC05"
              d="M5.28 14.3a7.2 7.2 0 0 1 0-4.6V6.61H1.28a12 12 0 0 0 0 10.78l4-3.09z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.45-3.45C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.61l4 3.09C6.23 6.86 8.88 4.75 12 4.75z"
            />
          </svg>
          <span>{loc === 'uk' ? 'Синхронізація' : 'Cloud Sync'}</span>
        </button>
      )}

      {(isOpen || (!user && Boolean(syncError))) && (
        <div className="absolute right-0 top-full mt-2 w-80 bg-white rounded-xl border border-slate-200 shadow-lg p-4 z-50 space-y-3 text-left">
          {user ? (
            <>
              <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 truncate">
                    {user.displayName || (loc === 'uk' ? 'Обліковий запис Google' : 'Google Account')}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">{user.email}</div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="text-slate-400 hover:text-slate-600 text-xs font-semibold"
                >
                  ✕
                </button>
              </div>

              {lastSummary && (
                <div className="grid grid-cols-3 gap-2 text-center bg-slate-50 rounded-lg p-2 tabular-nums">
                  <div>
                    <div className="text-sm font-bold text-slate-900">{lastSummary.farmsCount}</div>
                    <div className="text-[10px] text-slate-500">
                      {loc === 'uk' ? 'Господарств' : 'Farms'}
                    </div>
                  </div>
                  <div>
                    <div className="text-sm font-bold text-slate-900">{lastSummary.reportsCount}</div>
                    <div className="text-[10px] text-slate-500">
                      {loc === 'uk' ? 'Звітів' : 'Reports'}
                    </div>
                  </div>
                  <div>
                    <div className="text-sm font-bold text-emerald-700">{lastSummary.pricesCount}</div>
                    <div className="text-[10px] text-slate-500">
                      {loc === 'uk' ? 'Цін' : 'Prices'}
                    </div>
                  </div>
                </div>
              )}

              {syncError && (
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 break-words">
                  {syncError}
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={isSyncing}
                  onClick={() => void onManualSync()}
                  className="flex-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 rounded-lg transition-colors"
                >
                  {isSyncing
                    ? loc === 'uk'
                      ? 'Синхронізація...'
                      : 'Syncing...'
                    : loc === 'uk'
                      ? 'Синхронізувати зараз'
                      : 'Sync Now'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    void onSignOut();
                  }}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-rose-700 bg-slate-100 hover:bg-rose-50 rounded-lg transition-colors"
                >
                  {loc === 'uk' ? 'Вийти' : 'Sign Out'}
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="text-xs font-bold text-slate-900">
                  {loc === 'uk' ? 'Хмарна синхронізація' : 'Cloud Synchronization'}
                </div>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="text-slate-400 hover:text-slate-600 text-xs font-semibold"
                >
                  ✕
                </button>
              </div>
              {isNotConfigured ? (
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1.5">
                  <p className="font-semibold">
                    {loc === 'uk'
                      ? 'Хмарну синхронізацію ще не налаштовано для цього деплою.'
                      : 'Cloud sync is not configured for this deployment yet.'}
                  </p>
                  <p>
                    {loc === 'uk'
                      ? 'Додайте змінні VITE_FIREBASE_API_KEY, VITE_FIREBASE_AUTH_DOMAIN, VITE_FIREBASE_PROJECT_ID, VITE_FIREBASE_STORAGE_BUCKET, VITE_FIREBASE_MESSAGING_SENDER_ID, VITE_FIREBASE_APP_ID та VITE_FIREBASE_DATABASE_ID у налаштуваннях Vercel і виконайте Redeploy.'
                      : 'Add the VITE_FIREBASE_* variables in Vercel Environment Variables and trigger a Redeploy.'}
                  </p>
                </div>
              ) : isUnauthorizedDomain ? (
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1.5">
                  <p className="font-semibold">
                    {loc === 'uk'
                      ? `Домен «${currentHost}» ще не додано в Authorized domains у Firebase.`
                      : `Domain "${currentHost}" is not yet added to Firebase Authorized domains.`}
                  </p>
                  <p>
                    {loc === 'uk'
                      ? 'Додайте цей домен у Firebase Console → Authentication → Settings → Authorized domains, після чого вхід запрацює.'
                      : 'Add this hostname under Firebase Console → Authentication → Settings → Authorized domains.'}
                  </p>
                  <a
                    href={`https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/settings`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-block font-semibold text-emerald-700 hover:underline"
                  >
                    {loc === 'uk' ? 'Відкрити налаштування Firebase Auth ↗' : 'Open Firebase Auth settings ↗'}
                  </a>
                </div>
              ) : syncError ? (
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 break-words">
                  {syncError}
                </div>
              ) : null}
              {!isNotConfigured && (
                <button
                  type="button"
                  disabled={isSyncing}
                  onClick={() => void onSignIn()}
                  className="w-full px-3 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 rounded-lg transition-colors"
                >
                  {loc === 'uk' ? 'Увійти через Google' : 'Sign in with Google'}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
