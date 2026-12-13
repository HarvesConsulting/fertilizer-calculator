import React from 'react';

interface StyledSelectFieldProps {
    label: string;
    name: string;
    value: string;
    onChange: (e: React.ChangeEvent<HTMLSelectElement>) => void;
    options: { value: string; label: string }[];
    placeholder: string;
    disabled?: boolean;
    hasError?: boolean;
}

export const StyledSelectField: React.FC<StyledSelectFieldProps> = ({
    label,
    name,
    value,
    onChange,
    options,
    placeholder,
    disabled = false,
    hasError = false,
}) => {
    return (
        <div className="relative">
             <label htmlFor={name} className={`absolute text-sm duration-300 transform -translate-y-4 scale-75 top-2 z-10 origin-[0] px-2 rounded start-1 ${
                 hasError
                     ? 'text-rose-600 dark:text-rose-400 bg-rose-50/80 dark:bg-rose-950'
                     : 'text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900 peer-focus:text-emerald-700 dark:peer-focus:text-emerald-400'
             }`}>
                {label}
            </label>
            <select
                id={name}
                name={name}
                value={value}
                onChange={onChange}
                disabled={disabled}
                aria-invalid={hasError || undefined}
                className={`block w-full px-4 py-3 text-slate-900 dark:text-slate-100 border rounded-lg focus:outline-none focus:ring-0 peer disabled:bg-slate-100 dark:disabled:bg-slate-800/60 transition-colors ${
                    hasError
                        ? 'bg-rose-50/40 dark:bg-rose-950/40 border-rose-400 focus:border-rose-600'
                        : 'bg-slate-50 dark:bg-slate-800/60 border-slate-300 dark:border-slate-700 focus:border-emerald-600'
                }`}
            >
                <option value="">{placeholder}</option>
                {options.map(option => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                ))}
            </select>
        </div>
    );
};