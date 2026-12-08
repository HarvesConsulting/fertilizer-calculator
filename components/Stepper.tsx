import React from 'react';

interface StepperProps {
    currentStep: number;
    steps: string[];
    onStepClick?: (step: number) => void;
    maxClickableStep?: number;
}

export const Stepper: React.FC<StepperProps> = ({
    currentStep,
    steps,
    onStepClick,
    maxClickableStep,
}) => {
    const clickableLimit = maxClickableStep ?? currentStep;

    return (
        <div className="flex justify-center items-center">
            {steps.map((step, index) => {
                const stepNumber = index + 1;
                const isActive = stepNumber === currentStep;
                const isCompleted = stepNumber < currentStep;
                const isClickable = Boolean(onStepClick && stepNumber <= clickableLimit && stepNumber !== currentStep);

                const circleContent = (
                    <>
                        <div
                            className={`w-10 h-10 rounded-full flex items-center justify-center text-lg font-bold transition-colors duration-300 ${
                                isActive
                                    ? 'bg-emerald-600 text-white'
                                    : isCompleted
                                    ? 'bg-emerald-500 text-white'
                                    : isClickable
                                    ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200'
                                    : 'bg-slate-200 text-slate-500'
                            }`}
                        >
                            {isCompleted ? '✓' : stepNumber}
                        </div>
                        <p
                            className={`mt-2 text-sm text-center hidden md:block ${
                                isActive
                                    ? 'text-emerald-700 font-semibold'
                                    : isClickable
                                    ? 'text-slate-700 group-hover:text-emerald-700'
                                    : 'text-slate-500'
                            }`}
                        >
                            {step}
                        </p>
                    </>
                );

                return (
                    <React.Fragment key={step}>
                        {isClickable ? (
                            <button
                                type="button"
                                onClick={() => onStepClick?.(stepNumber)}
                                className="flex flex-col items-center group cursor-pointer focus:outline-none"
                            >
                                {circleContent}
                            </button>
                        ) : (
                            <div className="flex flex-col items-center">
                                {circleContent}
                            </div>
                        )}
                        {stepNumber < steps.length && (
                             <div className={`flex-1 h-1 mx-2 md:mx-4 transition-colors duration-300 ${isCompleted ? 'bg-emerald-500' : 'bg-slate-200'}`}></div>
                        )}
                    </React.Fragment>
                );
            })}
        </div>
    );
};