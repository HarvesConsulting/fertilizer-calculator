import React, { useEffect, useMemo, useState } from 'react';
import type { FarmProfile } from '../types';
import { Language, t } from '../i18n';
import { DEFAULT_FARM_ID, getFarmSummaryStats } from '../utils/farmProfiles';

interface FarmProfilesModalProps {
  isOpen: boolean;
  initialMode?: 'list' | 'create';
  initialEditFarmId?: string | null;
  profiles: FarmProfile[];
  activeFarmId: string;
  onClose: () => void;
  onSelectFarm: (farmId: string) => void;
  onCreateFarm: (payload: { name: string; region?: string; notes?: string }) => void;
  onUpdateFarm: (farmId: string, payload: { name: string; region?: string; notes?: string }) => void;
  onDeleteFarm: (farmId: string) => void;
  lang: Language;
}

export const FarmProfilesModal: React.FC<FarmProfilesModalProps> = ({
  isOpen,
  initialMode = 'list',
  initialEditFarmId = null,
  profiles,
  activeFarmId,
  onClose,
  onSelectFarm,
  onCreateFarm,
  onUpdateFarm,
  onDeleteFarm,
  lang,
}) => {
  const loc = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';

  const [isCreating, setIsCreating] = useState(initialMode === 'create');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [draftName, setDraftName] = useState('');
  const [draftRegion, setDraftRegion] = useState('');
  const [draftNotes, setDraftNotes] = useState('');
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setConfirmDeleteId(null);
    setFormError('');
    if (initialEditFarmId) {
      const target = profiles.find((p) => p.id === initialEditFarmId);
      if (target) {
        setIsCreating(false);
        setEditingId(target.id);
        setDraftName(target.name);
        setDraftRegion(target.region || '');
        setDraftNotes(target.notes || '');
        return;
      }
    }
    setIsCreating(initialMode === 'create');
    setEditingId(null);
    setDraftName('');
    setDraftRegion('');
    setDraftNotes('');
  }, [isOpen, initialMode, initialEditFarmId, profiles]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const statsByFarm = useMemo(() => {
    if (!isOpen) return {};
    const map: Record<string, ReturnType<typeof getFarmSummaryStats>> = {};
    profiles.forEach((p) => {
      map[p.id] = getFarmSummaryStats(p.id);
    });
    return map;
  }, [isOpen, profiles]);

  if (!isOpen) return null;

  const openCreateForm = () => {
    setEditingId(null);
    setConfirmDeleteId(null);
    setDraftName('');
    setDraftRegion('');
    setDraftNotes('');
    setFormError('');
    setIsCreating(true);
  };

  const openEditForm = (profile: FarmProfile) => {
    setIsCreating(false);
    setConfirmDeleteId(null);
    setEditingId(profile.id);
    setDraftName(profile.name);
    setDraftRegion(profile.region || '');
    setDraftNotes(profile.notes || '');
    setFormError('');
  };

  const cancelForm = () => {
    setIsCreating(false);
    setEditingId(null);
    setFormError('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = draftName.trim();
    if (!trimmedName) {
      setFormError(t('farmNameRequiredError', lang));
      return;
    }
    const payload = {
      name: trimmedName,
      region: draftRegion.trim() || undefined,
      notes: draftNotes.trim() || undefined,
    };

    if (editingId) {
      onUpdateFarm(editingId, payload);
      setEditingId(null);
    } else {
      onCreateFarm(payload);
      setIsCreating(false);
      onClose();
    }
  };

  const formatKgCompact = (kg: number) => {
    if (kg >= 1000) {
      return `${(kg / 1000).toFixed(1)} ${loc === 'uk' ? 'т' : 't'}`;
    }
    return `${Math.round(kg)} ${loc === 'uk' ? 'кг' : 'kg'}`;
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="farm-profiles-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
        {/* Header */}
        <div className="px-6 py-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4">
          <div className="space-y-1">
            <h2
              id="farm-profiles-modal-title"
              className="text-xl font-bold text-slate-900 dark:text-slate-100 tracking-tight"
            >
              {t('farmProfilesTitle', lang)}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {t('farmProfilesSubtitle', lang)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('farmCancelButton', lang)}
            className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-5 w-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {/* Create / Edit Form */}
          {(isCreating || editingId) && (
            <form
              onSubmit={handleSubmit}
              className="p-5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {editingId === DEFAULT_FARM_ID
                    ? loc === 'uk'
                      ? 'Назва основного господарства'
                      : loc === 'es'
                        ? 'Nombre de la explotación principal'
                        : 'Primary Farm Name'
                    : editingId
                      ? t('farmEditButton', lang)
                      : t('farmAddNewButton', lang)}
                </h3>
                <button
                  type="button"
                  onClick={cancelForm}
                  className="text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100"
                >
                  {t('farmCancelButton', lang)}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    {t('farmNameLabel', lang)} *
                  </label>
                  <input
                    type="text"
                    value={draftName}
                    onChange={(e) => {
                      setDraftName(e.target.value);
                      if (formError) setFormError('');
                    }}
                    placeholder={t('farmNamePlaceholder', lang)}
                    autoFocus
                    className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
                  />
                  {formError && (
                    <p className="text-xs text-rose-600 dark:text-rose-400 mt-1 font-medium">{formError}</p>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    {t('farmRegionLabel', lang)}
                  </label>
                  <input
                    type="text"
                    value={draftRegion}
                    onChange={(e) => setDraftRegion(e.target.value)}
                    placeholder={t('farmRegionPlaceholder', lang)}
                    className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    {t('farmNotesLabel', lang)}
                  </label>
                  <input
                    type="text"
                    value={draftNotes}
                    onChange={(e) => setDraftNotes(e.target.value)}
                    placeholder={t('farmNotesPlaceholder', lang)}
                    className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={cancelForm}
                  className="px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
                >
                  {t('farmCancelButton', lang)}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 transition-colors"
                >
                  {editingId ? t('farmSaveButton', lang) : t('farmCreateButton', lang)}
                </button>
              </div>
            </form>
          )}

          {/* Action bar to add new farm when form is closed */}
          {!isCreating && !editingId && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                {loc === 'uk'
                  ? `Усього господарств: ${profiles.length}`
                  : loc === 'es'
                    ? `Total explotaciones: ${profiles.length}`
                    : `Total farms: ${profiles.length}`}
              </span>
              <button
                type="button"
                onClick={openCreateForm}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 transition-colors whitespace-nowrap"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  className="h-4 w-4"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2.2}
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                </svg>
                <span>{t('farmAddNewButton', lang)}</span>
              </button>
            </div>
          )}

          {/* Profiles List */}
          <div className="space-y-2.5">
            {profiles.map((profile) => {
              const isActive = profile.id === activeFarmId;
              const stats = statsByFarm[profile.id] || {
                reportsCount: 0,
                totalAreaHa: 0,
                stockItemsCount: 0,
                totalStockKg: 0,
              };
              const isConfirmingDelete = confirmDeleteId === profile.id;

              return (
                <div
                  key={profile.id}
                  className={`p-4 rounded-xl border transition-colors ${
                    isActive
                      ? 'border-emerald-300 dark:border-emerald-700/80 bg-emerald-50/35 dark:bg-emerald-950/40'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50/60 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-900 dark:text-slate-100 text-base truncate">
                          {profile.name}
                        </span>
                        {profile.id === DEFAULT_FARM_ID && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                            {loc === 'uk' ? 'Основне' : loc === 'es' ? 'Principal' : 'Primary'}
                          </span>
                        )}
                        {isActive && (
                          <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                            · {t('farmActiveLabel', lang)}
                          </span>
                        )}
                      </div>

                      {(profile.region || profile.notes) && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 truncate">
                          {[profile.region, profile.notes].filter(Boolean).join(' · ')}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        <span>
                          {t('farmStatsAnalyses', lang, { count: stats.reportsCount })}
                        </span>
                        {stats.totalAreaHa > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              {stats.totalAreaHa} {loc === 'uk' ? 'га' : 'ha'}
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>
                          {t('farmStatsStock', lang, { count: stats.stockItemsCount })}
                          {stats.totalStockKg > 0
                            ? ` (${formatKgCompact(stats.totalStockKg)})`
                            : ''}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {!isActive && (
                        <button
                          type="button"
                          onClick={() => {
                            onSelectFarm(profile.id);
                            onClose();
                          }}
                          className="px-3.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors whitespace-nowrap"
                        >
                          {t('farmSwitchButton', lang)}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openEditForm(profile)}
                        className="px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors whitespace-nowrap"
                      >
                        {t('farmEditButton', lang)}
                      </button>
                      {profiles.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDeleteId(isConfirmingDelete ? null : profile.id)
                          }
                          aria-label={t('farmDeleteButton', lang)}
                          className="p-1.5 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 rounded-lg transition-colors"
                        >
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            className="h-4 w-4"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                            strokeWidth={2}
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                            />
                          </svg>
                        </button>
                      )}
                    </div>
                  </div>

                  {isConfirmingDelete && (
                    <div className="mt-3 pt-3 border-t border-rose-200 dark:border-rose-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <p className="text-xs text-rose-700 dark:text-rose-400 font-medium">
                        {t('farmConfirmDeleteText', lang, { name: profile.name })}
                      </p>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/70"
                        >
                          {t('farmCancelButton', lang)}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteFarm(profile.id);
                            setConfirmDeleteId(null);
                          }}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-rose-600 rounded-lg hover:bg-rose-700"
                        >
                          {t('farmConfirmDeleteYes', lang)}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
