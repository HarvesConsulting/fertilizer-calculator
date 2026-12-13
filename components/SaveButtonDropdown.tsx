import React, { useState, useEffect, useRef, useId } from 'react';

export interface DropdownAction {
    label: string;
    description?: string;
    badge?: string;
    badgeVariant?: 'emerald' | 'amber' | 'indigo' | 'slate';
    onClick: () => void;
    iconType?: 'txt' | 'json' | 'upload' | 'save' | 'xlsx' | 'check' | 'reset' | 'trash' | 'copy';
    disabled?: boolean;
    variant?: 'default' | 'danger' | 'success';
    dividerBefore?: boolean;
}

interface DropdownButtonProps {
    actions: DropdownAction[];
    buttonLabel: string;
    buttonIcon: React.ReactNode;
    headerContent?: React.ReactNode;
    statusBadge?: React.ReactNode;
    buttonClassName?: string;
    menuWidthClass?: string;
    align?: 'left' | 'right';
    alwaysShowLabel?: boolean;
    title?: string;
}

const TxtIcon = () => (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 shrink-0 text-slate-500 dark:text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
    </svg>
);

const JsonIcon = () => (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 shrink-0 text-slate-500 dark:text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4" />
    </svg>
);

const XlsxIcon = () => (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 17v-2m3 2v-4m3 2v-6m-8-4h5l5 5v11a2 2 0 01-2 2H6a2 2 0 01-2-2V7a2 2 0 012-2z" />
    </svg>
);

const UploadIcon = () => (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
    </svg>
);

const SaveIcon = () => (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" />
    </svg>
);

const CheckIcon = () => (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
    </svg>
);

const CopyIcon = () => (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 shrink-0 text-slate-500 dark:text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
    </svg>
);

const ResetIcon = () => (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 shrink-0 text-slate-500 dark:text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
    </svg>
);

const TrashIcon = () => (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 shrink-0 text-rose-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
    </svg>
);

const ICONS: Record<string, React.ReactNode> = {
    'txt': <TxtIcon />,
    'json': <JsonIcon />,
    'xlsx': <XlsxIcon />,
    'upload': <UploadIcon />,
    'save': <SaveIcon />,
    'check': <CheckIcon />,
    'copy': <CopyIcon />,
    'reset': <ResetIcon />,
    'trash': <TrashIcon />,
};

const BADGE_CLASSES: Record<NonNullable<DropdownAction['badgeVariant']>, string> = {
    emerald: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/70',
    amber: 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70',
    indigo: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/70',
    slate: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800',
};

export const DropdownButton: React.FC<DropdownButtonProps> = ({
    actions,
    buttonLabel,
    buttonIcon,
    headerContent,
    statusBadge,
    buttonClassName,
    menuWidthClass = 'w-64',
    align = 'right',
    alwaysShowLabel = false,
    title,
}) => {
    const [isOpen, setIsOpen] = useState(false);
    const dropdownRef = useRef<HTMLDivElement>(null);
    const uniqueId = useId();
    const buttonId = `dropdown-button-${uniqueId}`;
    const menuId = `dropdown-menu-${uniqueId}`;

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        };

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setIsOpen(false);
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, []);

    const handleActionClick = (action: DropdownAction) => {
        if (action.disabled) return;
        action.onClick();
        setIsOpen(false);
    };

    if (actions.length === 0) return null;

    const alignmentClass = align === 'left'
        ? 'left-0 origin-top-left'
        : 'left-0 sm:right-0 sm:left-auto origin-top-right';

    return (
        <div className="relative inline-block text-left w-full sm:w-auto" ref={dropdownRef}>
            <button
                type="button"
                onClick={() => setIsOpen(prev => !prev)}
                className={
                    buttonClassName ||
                    'w-full sm:w-auto inline-flex justify-center items-center gap-2 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-semibold py-2.5 px-4 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors border border-slate-300 dark:border-slate-700 whitespace-nowrap'
                }
                id={buttonId}
                title={title}
                aria-haspopup="true"
                aria-expanded={isOpen}
                aria-controls={isOpen ? menuId : undefined}
            >
                {buttonIcon}
                <span className={alwaysShowLabel ? 'inline' : 'hidden sm:inline'}>{buttonLabel}</span>
                {statusBadge}
                <svg
                    className={`-mr-0.5 ml-1 h-4 w-4 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    aria-hidden="true"
                >
                    <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 10.94l3.71-3.71a.75.75 0 111.06 1.06l-4.25 4.25a.75.75 0 01-1.06 0L5.23 8.27a.75.75 0 01.02-1.06z" clipRule="evenodd" />
                </svg>
            </button>

            {isOpen && (
                <div
                    className={`absolute ${alignmentClass} z-30 mt-2 ${menuWidthClass} max-w-[calc(100vw-2rem)] rounded-xl bg-white dark:bg-slate-900 shadow-xl ring-1 ring-slate-200 focus:outline-none overflow-hidden`}
                    id={menuId}
                    role="menu"
                    aria-orientation="vertical"
                    aria-labelledby={buttonId}
                >
                    {headerContent && (
                        <div className="border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/80 dark:bg-slate-800/45 px-4 py-3">
                            {headerContent}
                        </div>
                    )}
                    <div className="py-1.5" role="none">
                        {actions.map((action, index) => {
                            const variantText = action.variant === 'danger'
                                ? 'text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60'
                                : action.variant === 'success'
                                    ? 'text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50/70 dark:hover:bg-emerald-950/60'
                                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70';

                            return (
                                <React.Fragment key={index}>
                                    {action.dividerBefore && <div className="my-1 border-t border-slate-100 dark:border-slate-800/80" role="separator" />}
                                    <button
                                        type="button"
                                        disabled={action.disabled}
                                        onClick={() => handleActionClick(action)}
                                        className={`w-full text-left px-4 py-2.5 text-sm flex items-start gap-3 transition-colors ${
                                            action.disabled
                                                ? 'opacity-45 cursor-not-allowed text-slate-400 bg-white dark:bg-slate-900'
                                                : variantText
                                        }`}
                                        role="menuitem"
                                    >
                                        {action.iconType && (
                                            <span className="mt-0.5">{ICONS[action.iconType]}</span>
                                        )}
                                        <span className="flex-1 min-w-0">
                                            <span className="flex items-center justify-between gap-2">
                                                <span className="font-medium truncate">{action.label}</span>
                                                {action.badge && (
                                                    <span
                                                        className={`shrink-0 px-1.5 py-0.5 text-[11px] font-semibold rounded ${
                                                            BADGE_CLASSES[action.badgeVariant || 'slate']
                                                        }`}
                                                    >
                                                        {action.badge}
                                                    </span>
                                                )}
                                            </span>
                                            {action.description && (
                                                <span className="block text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                                                    {action.description}
                                                </span>
                                            )}
                                        </span>
                                    </button>
                                </React.Fragment>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
};
