import React, { useEffect, useMemo, useRef, useState } from 'react';

export interface CultureSelectOption {
    value: string;
    label: string;
}

interface SearchableCultureSelectProps {
    id?: string;
    label?: string;
    variant?: 'floating' | 'compact';
    value: string;
    onChange: (nextValue: string) => void;
    options: CultureSelectOption[];
    placeholder: string;
    emptyOptionLabel?: string;
    disabled?: boolean;
    hasError?: boolean;
    noResultsLabel?: string;
}

function rankAndFilterOptions(
    options: CultureSelectOption[],
    rawQuery: string
): CultureSelectOption[] {
    const q = rawQuery.trim().toLowerCase();
    if (!q) return options;

    const startsWith: CultureSelectOption[] = [];
    const wordStartsWith: CultureSelectOption[] = [];
    const contains: CultureSelectOption[] = [];

    for (const opt of options) {
        const lower = opt.label.toLowerCase();
        if (lower.startsWith(q)) {
            startsWith.push(opt);
        } else {
            const words = lower.split(/[\s(,/\\-]+/).filter(Boolean);
            if (words.some((w) => w.startsWith(q))) {
                wordStartsWith.push(opt);
            } else if (lower.includes(q)) {
                contains.push(opt);
            }
        }
    }

    return [...startsWith, ...wordStartsWith, ...contains];
}

function renderHighlightedLabel(label: string, query: string): React.ReactNode {
    const q = query.trim();
    if (!q) return label;
    const idx = label.toLowerCase().indexOf(q.toLowerCase());
    if (idx === -1) return label;
    const before = label.slice(0, idx);
    const match = label.slice(idx, idx + q.length);
    const after = label.slice(idx + q.length);
    return (
        <>
            {before}
            <mark className="bg-emerald-100 dark:bg-emerald-900/70 text-emerald-950 dark:text-emerald-200 rounded px-0.5 font-semibold">
                {match}
            </mark>
            {after}
        </>
    );
}

export const SearchableCultureSelect: React.FC<SearchableCultureSelectProps> = ({
    id,
    label,
    variant = 'floating',
    value,
    onChange,
    options,
    placeholder,
    emptyOptionLabel,
    disabled = false,
    hasError = false,
    noResultsLabel = 'Культуру не знайдено',
}) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const listRef = useRef<HTMLUListElement>(null);

    const selectedOption = useMemo(
        () => options.find((o) => o.value === value) || null,
        [options, value]
    );

    const [isOpen, setIsOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [highlightedIndex, setHighlightedIndex] = useState(0);

    const filteredOptions = useMemo(
        () => rankAndFilterOptions(options, query),
        [options, query]
    );

    // Close on outside click
    useEffect(() => {
        if (!isOpen) return;
        const handlePointerDown = (e: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
                setIsOpen(false);
                setQuery('');
            }
        };
        document.addEventListener('mousedown', handlePointerDown);
        return () => document.removeEventListener('mousedown', handlePointerDown);
    }, [isOpen]);

    // Keep highlighted index valid when filtered list changes
    useEffect(() => {
        setHighlightedIndex(0);
    }, [query, isOpen]);

    // Scroll highlighted item into view on keyboard navigation
    useEffect(() => {
        if (!isOpen || !listRef.current) return;
        const activeEl = listRef.current.querySelector<HTMLElement>(
            `[data-option-index="${highlightedIndex}"]`
        );
        if (activeEl) {
            activeEl.scrollIntoView({ block: 'nearest' });
        }
    }, [highlightedIndex, isOpen]);

    const handleSelect = (val: string) => {
        onChange(val);
        setIsOpen(false);
        setQuery('');
    };

    const handleFocus = () => {
        if (disabled) return;
        setIsOpen(true);
        setQuery('');
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (disabled) return;
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (!isOpen) {
                setIsOpen(true);
                return;
            }
            setHighlightedIndex((prev) =>
                filteredOptions.length > 0 ? Math.min(prev + 1, filteredOptions.length - 1) : 0
            );
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (!isOpen) {
                setIsOpen(true);
                return;
            }
            setHighlightedIndex((prev) => Math.max(prev - 1, 0));
        } else if (e.key === 'Enter') {
            if (isOpen) {
                e.preventDefault();
                const target = filteredOptions[highlightedIndex] || filteredOptions[0];
                if (target) {
                    handleSelect(target.value);
                }
            }
        } else if (e.key === 'Escape') {
            if (isOpen) {
                e.preventDefault();
                setIsOpen(false);
                setQuery('');
                inputRef.current?.blur();
            }
        } else if (e.key === 'Tab') {
            setIsOpen(false);
            setQuery('');
        }
    };

    const displayValue = isOpen ? query : selectedOption ? selectedOption.label : value || '';
    const isFloating = variant === 'floating';

    return (
        <div ref={containerRef} className="relative">
            {isFloating && label && (
                <label
                    htmlFor={id}
                    className={`absolute text-sm duration-300 transform -translate-y-4 scale-75 top-2 z-10 origin-[0] px-2 rounded start-1 pointer-events-none ${
                        hasError
                            ? 'text-rose-600 dark:text-rose-400 bg-rose-50/80 dark:bg-rose-950'
                            : isOpen
                              ? 'text-emerald-700 dark:text-emerald-400 bg-slate-50 dark:bg-slate-900'
                              : 'text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900'
                    }`}
                >
                    {label}
                </label>
            )}

            <div className="relative">
                <input
                    ref={inputRef}
                    id={id}
                    type="text"
                    role="combobox"
                    aria-expanded={isOpen}
                    aria-autocomplete="list"
                    aria-invalid={hasError || undefined}
                    autoComplete="off"
                    disabled={disabled}
                    value={displayValue}
                    placeholder={
                        isOpen && selectedOption
                            ? selectedOption.label
                            : placeholder
                    }
                    onFocus={handleFocus}
                    onClick={() => {
                        if (!disabled && !isOpen) {
                            setIsOpen(true);
                            setQuery('');
                        }
                    }}
                    onChange={(e) => {
                        if (!isOpen) setIsOpen(true);
                        setQuery(e.target.value);
                    }}
                    onKeyDown={handleKeyDown}
                    className={
                        isFloating
                            ? `block w-full pl-4 pr-14 py-3 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border rounded-lg focus:outline-none focus:ring-0 disabled:bg-slate-100 dark:disabled:bg-slate-800/60 transition-colors ${
                                  hasError
                                      ? 'bg-rose-50/40 dark:bg-rose-950/40 border-rose-400 focus:border-rose-600'
                                      : isOpen
                                        ? 'bg-white dark:bg-slate-900 border-emerald-600'
                                        : 'bg-slate-50 dark:bg-slate-800/60 border-slate-300 dark:border-slate-700 focus:border-emerald-600'
                              }`
                            : `w-full rounded-xl border pl-3 pr-14 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 transition-colors ${
                                  hasError
                                      ? 'border-rose-400 focus:border-rose-600'
                                      : isOpen
                                        ? 'border-emerald-500'
                                        : 'border-slate-300 dark:border-slate-700 focus:border-emerald-500'
                              }`
                    }
                />

                <div className="absolute inset-y-0 right-0 flex items-center gap-0.5 pr-2">
                    {((isOpen && query) || (!isOpen && value && emptyOptionLabel !== undefined)) && (
                        <button
                            type="button"
                            tabIndex={-1}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                                if (isOpen && query) {
                                    setQuery('');
                                    inputRef.current?.focus();
                                } else {
                                    handleSelect('');
                                }
                            }}
                            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded transition-colors cursor-pointer"
                            aria-label="Clear"
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                            </svg>
                        </button>
                    )}
                    <button
                        type="button"
                        tabIndex={-1}
                        disabled={disabled}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                            if (isOpen) {
                                setIsOpen(false);
                                setQuery('');
                            } else {
                                setIsOpen(true);
                                setQuery('');
                                inputRef.current?.focus();
                            }
                        }}
                        className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors cursor-pointer"
                        aria-label="Toggle options"
                    >
                        <svg
                            xmlns="http://www.w3.org/2000/svg"
                            className={`h-4 w-4 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                            strokeWidth={2}
                        >
                            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                        </svg>
                    </button>
                </div>
            </div>

            {isOpen && (
                <ul
                    ref={listRef}
                    role="listbox"
                    className="absolute z-40 mt-1.5 w-full max-h-64 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl py-1 text-sm"
                >
                    {emptyOptionLabel && !query.trim() && (
                        <li
                            role="option"
                            aria-selected={value === ''}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => handleSelect('')}
                            className={`px-3.5 py-2 cursor-pointer transition-colors ${
                                value === ''
                                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 font-semibold'
                                    : 'text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                        >
                            {emptyOptionLabel}
                        </li>
                    )}

                    {filteredOptions.length === 0 ? (
                        <li className="px-3.5 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                            {noResultsLabel}
                        </li>
                    ) : (
                        filteredOptions.map((opt, idx) => {
                            const isSelected = opt.value === value;
                            const isHighlighted = idx === highlightedIndex;
                            return (
                                <li
                                    key={opt.value}
                                    data-option-index={idx}
                                    role="option"
                                    aria-selected={isSelected}
                                    onMouseEnter={() => setHighlightedIndex(idx)}
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={() => handleSelect(opt.value)}
                                    className={`flex items-center justify-between gap-2 px-3.5 py-2 cursor-pointer transition-colors ${
                                        isHighlighted
                                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200'
                                            : isSelected
                                              ? 'bg-slate-50 dark:bg-slate-800/70 text-emerald-700 dark:text-emerald-300 font-semibold'
                                              : 'text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                                    }`}
                                >
                                    <span className="truncate">
                                        {renderHighlightedLabel(opt.label, query)}
                                    </span>
                                    {isSelected && (
                                        <svg
                                            xmlns="http://www.w3.org/2000/svg"
                                            className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0"
                                            fill="none"
                                            viewBox="0 0 24 24"
                                            stroke="currentColor"
                                            strokeWidth={2.5}
                                        >
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                                        </svg>
                                    )}
                                </li>
                            );
                        })
                    )}
                </ul>
            )}
        </div>
    );
};
