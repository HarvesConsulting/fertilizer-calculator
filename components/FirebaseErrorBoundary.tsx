import React from 'react';

interface FirebaseErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class FirebaseErrorBoundary extends React.Component<
  { children: React.ReactNode },
  FirebaseErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): FirebaseErrorBoundaryState {
    let message = error?.message || 'Сталася неочікувана помилка синхронізації.';
    try {
      const parsed = JSON.parse(message);
      if (parsed && typeof parsed.error === 'string') {
        if (parsed.error.toLowerCase().includes('quota exceeded')) {
          message =
            'Перевищено добову квоту хмарної бази даних. Квота оновиться наступної доби; локальна робота збережена.';
        } else if (parsed.error.toLowerCase().includes('permission')) {
          message = 'Помилка доступу до хмарної бази даних. Спробуйте вийти та увійти знову.';
        } else {
          message = parsed.error;
        }
      }
    } catch {
      // keep original message
    }
    return { hasError: true, message };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Application ErrorBoundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-800/60 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm space-y-4 text-center">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">Виникла помилка під час роботи</h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
              className="px-4 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors"
            >
              Перезавантажити сторінку
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
