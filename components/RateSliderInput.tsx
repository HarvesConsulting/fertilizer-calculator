import React, { useMemo } from 'react';

interface RateSliderInputProps {
    value: string | number | null | undefined;
    numericValue: number;
    onChange: (rawValue: string) => void;
    onBlur?: () => void;
    min?: number;
    baseMax?: number;
    step?: number;
    inputStep?: number | 'any';
    autoValue?: number | null;
    unit?: string;
    disabled?: boolean;
    placeholder?: string;
    ariaLabel?: string;
    accent?: 'emerald' | 'amber';
    variant?: 'wide' | 'compact';
    highlightInput?: boolean;
    resetAction?: React.ReactNode;
}

function roundUpScale(val: number, stepUnit: number): number {
    if (val <= 0) return stepUnit;
    return Math.ceil(val / stepUnit) * stepUnit;
}

export const RateSliderInput: React.FC<RateSliderInputProps> = ({
    value,
    numericValue,
    onChange,
    onBlur,
    min = 0,
    baseMax = 500,
    step = 5,
    inputStep = 1,
    autoValue = null,
    unit,
    disabled = false,
    placeholder = '0',
    ariaLabel,
    accent = 'emerald',
    variant = 'compact',
    highlightInput = false,
    resetAction,
}) => {
    const safeNumeric = Number.isFinite(numericValue) && numericValue > 0 ? numericValue : 0;

    // Keep slider max stable during normal dragging, while still accommodating high auto rates or typed overrides
    const sliderMax = useMemo(() => {
        const isTons = step < 1;
        const roundUnit = isTons ? 2 : 100;
        let maxVal = baseMax;
        if (autoValue && autoValue > 0) {
            maxVal = Math.max(maxVal, roundUpScale(autoValue * 1.8, roundUnit));
        }
        if (safeNumeric > maxVal) {
            maxVal = roundUpScale(safeNumeric * 1.25, roundUnit);
        }
        return maxVal;
    }, [baseMax, autoValue, safeNumeric, step]);

    const sliderValue = Math.min(sliderMax, Math.max(min, safeNumeric));
    const displayValue = value === null || value === undefined ? '' : value;

    const accentRangeClass =
        accent === 'amber'
            ? 'accent-amber-600 focus:ring-amber-500/30'
            : 'accent-emerald-600 focus:ring-emerald-500/30';

    const inputBorderClass =
        accent === 'amber'
            ? highlightInput
                ? 'border-amber-500 bg-amber-50/40 dark:bg-amber-950/40 text-amber-950 dark:text-amber-200 focus:ring-amber-500'
                : 'border-amber-300 dark:border-amber-700/80 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:ring-amber-500'
            : highlightInput
              ? 'border-emerald-300 dark:border-emerald-700/80 bg-emerald-50/50 dark:bg-emerald-950/40 text-slate-900 dark:text-slate-100 focus:ring-emerald-500'
              : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:ring-emerald-500';

    const formatBound = (n: number) =>
        Number.isInteger(n) ? String(n) : n.toFixed(1);

    if (variant === 'wide') {
        return (
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 w-full">
                <div className="flex-1 min-w-0">
                    <input
                        type="range"
                        min={min}
                        max={sliderMax}
                        step={step}
                        disabled={disabled}
                        value={sliderValue}
                        onChange={(e) => onChange(e.target.value)}
                        aria-label={ariaLabel}
                        className={`w-full h-2 rounded-lg bg-slate-200 dark:bg-slate-700 cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 focus:outline-none focus:ring-2 ${accentRangeClass}`}
                    />
                    <div className="flex items-center justify-between text-[10px] text-slate-400 tabular-nums mt-0.5 select-none">
                        <span>{formatBound(min)}</span>
                        <span>
                            {formatBound(sliderMax)}
                            {unit ? ` ${unit}` : ''}
                        </span>
                    </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    <div className="relative flex items-center">
                        <input
                            type="number"
                            min={min}
                            step={inputStep}
                            disabled={disabled}
                            value={displayValue}
                            onWheel={(e) => e.currentTarget.blur()}
                            onChange={(e) => onChange(e.target.value)}
                            onBlur={onBlur}
                            placeholder={placeholder}
                            aria-label={ariaLabel}
                            className={`w-28 ${unit ? 'pl-2.5 pr-11' : 'px-2.5'} py-1.5 text-sm font-bold text-right border rounded-lg tabular-nums focus:outline-none focus:ring-2 disabled:bg-slate-100 dark:disabled:bg-slate-800/60 disabled:border-slate-200 dark:disabled:border-slate-800 disabled:text-slate-400 ${inputBorderClass}`}
                        />
                        {unit && (
                            <span className="pointer-events-none absolute right-2.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                {unit}
                            </span>
                        )}
                    </div>
                    {resetAction}
                </div>
            </div>
        );
    }

    return (
        <div className="w-full min-w-[185px] sm:min-w-[210px] space-y-1.5">
            <div className="flex items-center justify-end gap-1.5">
                {resetAction}
                <div className="relative flex items-center">
                    <input
                        type="number"
                        min={min}
                        step={inputStep}
                        disabled={disabled}
                        value={displayValue}
                        onWheel={(e) => e.currentTarget.blur()}
                        onChange={(e) => onChange(e.target.value)}
                        onBlur={onBlur}
                        placeholder={placeholder}
                        aria-label={ariaLabel}
                        className={`w-24 ${unit ? 'pl-2 pr-9' : 'px-2.5'} py-1 text-sm font-bold text-right border rounded-lg tabular-nums focus:outline-none focus:ring-2 disabled:bg-slate-100 dark:disabled:bg-slate-800/60 disabled:border-slate-200 dark:disabled:border-slate-800 disabled:text-slate-400 ${inputBorderClass}`}
                    />
                    {unit && (
                        <span className="pointer-events-none absolute right-2 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                            {unit}
                        </span>
                    )}
                </div>
            </div>
            <div>
                <input
                    type="range"
                    min={min}
                    max={sliderMax}
                    step={step}
                    disabled={disabled}
                    value={sliderValue}
                    onChange={(e) => onChange(e.target.value)}
                    aria-label={ariaLabel}
                    className={`w-full h-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 focus:outline-none focus:ring-2 ${accentRangeClass}`}
                />
                <div className="flex items-center justify-between text-[10px] text-slate-400 tabular-nums leading-none mt-0.5 select-none">
                    <span>{formatBound(min)}</span>
                    <span>{formatBound(sliderMax)}</span>
                </div>
            </div>
        </div>
    );
};
