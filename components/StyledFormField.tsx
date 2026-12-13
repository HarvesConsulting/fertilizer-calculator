import React from 'react';
import { Tooltip } from './Tooltip';
import { InfoIcon } from './InfoIcon';

interface StyledFormFieldProps {
    label: string;
    name: string;
    value: string;
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
    unit: string;
    type?: string;
    step?: string;
    min?: string;
    max?: string;
    disabled?: boolean;
    tooltipText?: string;
    required?: boolean;
    hasError?: boolean;
}

export const StyledFormField: React.FC<StyledFormFieldProps> = ({
    label,
    name,
    value,
    onChange,
    unit,
    type = 'number',
    step = "any",
    min = "0",
    max,
    disabled = false,
    tooltipText,
    required = true,
    hasError = false,
}) => {
    return (
        <div className="relative group">
            <input
                type={type}
                id={name}
                name={name}
                value={value}
                onChange={onChange}
                onWheel={type === 'number' ? (e) => e.currentTarget.blur() : undefined}
                step={step}
                min={min}
                max={max}
                disabled={disabled}
                aria-invalid={hasError || undefined}
                className={`block w-full px-4 py-3 text-slate-900 dark:text-slate-100 border rounded-lg appearance-none focus:outline-none focus:ring-0 peer disabled:bg-slate-200 dark:disabled:bg-slate-700 disabled:cursor-not-allowed disabled:text-slate-500 dark:disabled:text-slate-400 transition-colors ${
                    hasError
                        ? 'bg-rose-50/40 dark:bg-rose-950/40 border-rose-400 focus:border-rose-600'
                        : 'bg-slate-50 dark:bg-slate-800/60 border-slate-300 dark:border-slate-700 focus:border-emerald-600'
                }`}
                placeholder=" "
                required={required}
            />
            <label
                htmlFor={name}
                className="absolute text-slate-500 dark:text-slate-400 duration-300 transform -translate-y-4 scale-75 top-2 z-10 origin-[0] bg-slate-50 dark:bg-slate-900 px-2 rounded peer-focus:px-2 peer-focus:text-emerald-700 dark:peer-focus:text-emerald-400 peer-placeholder-shown:scale-100 peer-placeholder-shown:-translate-y-1/2 peer-placeholder-shown:top-1/2 peer-focus:top-2 peer-focus:scale-75 peer-focus:-translate-y-4 rtl:peer-focus:translate-x-1/4 rtl:peer-focus:left-auto start-1"
            >
                <span className="flex items-center gap-1.5">
                    {label}
                    {tooltipText && (
                        <Tooltip text={tooltipText}>
                             <InfoIcon className="h-4 w-4 text-slate-400 group-hover:text-emerald-600 dark:group-hover:text-emerald-300 transition-colors" />
                        </Tooltip>
                    )}
                </span>
            </label>
            {unit && (
                <div className="absolute inset-y-0 right-0 flex items-center pr-1 pointer-events-none">
                    <span className="h-[calc(100%-2px)] flex items-center px-3 bg-slate-100 dark:bg-slate-800 border-l border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-sm rounded-r-md group-focus-within:border-emerald-600">
                        {unit}
                    </span>
                </div>
            )}
        </div>
    );
};