import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import type { Language } from '../i18n';
import {
  checkIsAdminUser,
  fetchRecentVisitors,
  fetchUniqueVisitorsCount,
  isBootstrappedAdmin,
  type VisitorRecord,
} from '../utils/visitorAnalytics';

interface AdminVisitorCounterProps {
  user: User | null;
  lang: Language;
  refreshSignal?: number;
}

export const AdminVisitorCounter: React.FC<AdminVisitorCounterProps> = ({
  user,
  lang,
  refreshSignal = 0,
}) => {
  const loc = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';
  const [isAdmin, setIsAdmin] = useState<boolean>(() => isBootstrappedAdmin(user));
  const [uniqueCount, setUniqueCount] = useState<number | null>(null);
  const [visitors, setVisitors] = useState<VisitorRecord[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isLoadingCount, setIsLoadingCount] = useState(false);
  const [isLoadingList, setIsLoadingList] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    if (!user) {
      setIsAdmin(false);
      setUniqueCount(null);
      setVisitors([]);
      setIsOpen(false);
      return;
    }
    if (isBootstrappedAdmin(user)) {
      setIsAdmin(true);
      return;
    }
    void checkIsAdminUser(user).then((result) => {
      if (active) setIsAdmin(result);
    });
    return () => {
      active = false;
    };
  }, [user?.uid, user?.email, user?.emailVerified]);

  const loadCount = useCallback(async () => {
    if (!isAdmin) return;
    setIsLoadingCount(true);
    setErrorMsg(null);
    try {
      const count = await fetchUniqueVisitorsCount();
      setUniqueCount(count);
    } catch {
      setErrorMsg(
        loc === 'uk'
          ? 'Не вдалося завантажити лічильник відвідувачів.'
          : loc === 'es'
            ? 'No se pudo cargar el contador de visitantes.'
            : 'Failed to load visitor count.'
      );
    } finally {
      setIsLoadingCount(false);
    }
  }, [isAdmin, loc]);

  const loadList = useCallback(async () => {
    if (!isAdmin) return;
    setIsLoadingList(true);
    setErrorMsg(null);
    try {
      const [count, recent] = await Promise.all([
        fetchUniqueVisitorsCount(),
        fetchRecentVisitors(50),
      ]);
      setUniqueCount(count);
      setVisitors(recent);
    } catch {
      setErrorMsg(
        loc === 'uk'
          ? 'Не вдалося завантажити список користувачів.'
          : loc === 'es'
            ? 'No se pudo cargar la lista de usuarios.'
            : 'Failed to load visitors list.'
      );
    } finally {
      setIsLoadingList(false);
    }
  }, [isAdmin, loc]);

  useEffect(() => {
    if (!isAdmin) return;
    void loadCount();
  }, [isAdmin, refreshSignal, loadCount]);

  useEffect(() => {
    if (!isOpen || !isAdmin) return;
    void loadList();
  }, [isOpen, isAdmin, loadList]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  if (!isAdmin || !user) {
    return null;
  }

  const localeTag = loc === 'uk' ? 'uk-UA' : loc === 'es' ? 'es-ES' : 'en-GB';
  const formatDateTime = (d: Date | null) => {
    if (!d) return '—';
    try {
      return new Intl.DateTimeFormat(localeTag, {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(d);
    } catch {
      return d.toLocaleDateString();
    }
  };

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        title={
          loc === 'uk'
            ? 'Унікальні користувачі калькулятора (статистика адміністратора)'
            : loc === 'es'
              ? 'Usuarios únicos de la calculadora (solo administrador)'
              : 'Unique calculator visitors (admin only)'
        }
        aria-expanded={isOpen}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          isOpen
            ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70'
        }`}
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z"
          />
        </svg>
        <span className="hidden md:inline text-slate-500 dark:text-slate-400">
          {loc === 'uk' ? 'Користувачів:' : loc === 'es' ? 'Usuarios:' : 'Visitors:'}
        </span>
        <span className="font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
          {isLoadingCount && uniqueCount === null ? '…' : uniqueCount ?? '—'}
        </span>
      </button>

      {isOpen && (
        <div className="absolute right-0 top-full mt-2 w-80 sm:w-96 max-w-[calc(100vw-2rem)] bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-lg z-50 overflow-hidden text-left">
          <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                {loc === 'uk'
                  ? 'Унікальні відвідувачі'
                  : loc === 'es'
                    ? 'Visitantes únicos'
                    : 'Unique Visitors'}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {loc === 'uk'
                  ? 'Видно лише адміністратору'
                  : loc === 'es'
                    ? 'Visible solo para el administrador'
                    : 'Visible to administrator only'}
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void loadList()}
                disabled={isLoadingList}
                title={loc === 'uk' ? 'Оновити' : loc === 'es' ? 'Actualizar' : 'Refresh'}
                className="p-1.5 rounded-lg text-slate-500 hover:text-emerald-700 dark:text-slate-400 dark:hover:text-emerald-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  className={`h-3.5 w-3.5 ${isLoadingList ? 'animate-spin' : ''}`}
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2.2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                  />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 text-xs font-semibold cursor-pointer"
              >
                ✕
              </button>
            </div>
          </div>

          <div className="px-4 py-3 bg-slate-50/70 dark:bg-slate-800/40 border-b border-slate-100 dark:border-slate-800 flex items-baseline justify-between">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              {loc === 'uk'
                ? 'Усього унікальних акаунтів Google'
                : loc === 'es'
                  ? 'Total de cuentas de Google únicas'
                  : 'Total unique Google accounts'}
            </span>
            <span className="text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
              {uniqueCount ?? '—'}
            </span>
          </div>

          {errorMsg && (
            <div className="m-3 p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 text-xs text-rose-700 dark:text-rose-200">
              {errorMsg}
            </div>
          )}

          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
            {isLoadingList && visitors.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                {loc === 'uk' ? 'Завантаження...' : loc === 'es' ? 'Cargando...' : 'Loading...'}
              </div>
            ) : visitors.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                {loc === 'uk'
                  ? 'Записів про відвідувачів ще немає.'
                  : loc === 'es'
                    ? 'Aún no hay registros de visitantes.'
                    : 'No visitor records yet.'}
              </div>
            ) : (
              visitors.map((visitor) => {
                const initial = (visitor.displayName || visitor.email || 'U')
                  .slice(0, 1)
                  .toUpperCase();
                return (
                  <div
                    key={visitor.uid}
                    className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {visitor.photoURL ? (
                        <img
                          src={visitor.photoURL}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="h-7 w-7 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                        />
                      ) : (
                        <span className="h-7 w-7 rounded-full bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center justify-center shrink-0">
                          {initial}
                        </span>
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {visitor.displayName || visitor.email}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {visitor.email}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                        {visitor.visitCount}{' '}
                        {loc === 'uk' ? 'віз.' : loc === 'es' ? 'vis.' : 'visits'}
                      </div>
                      <div
                        className="text-[10px] text-slate-400 dark:text-slate-500 tabular-nums"
                        title={
                          visitor.firstVisitAt
                            ? `${loc === 'uk' ? 'Перший вхід' : 'First visit'}: ${formatDateTime(visitor.firstVisitAt)}`
                            : undefined
                        }
                      >
                        {formatDateTime(visitor.lastVisitAt)}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
