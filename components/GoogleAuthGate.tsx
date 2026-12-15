import React from 'react';
import { FIREBASE_PROJECT_ID } from '../firebase';
import type { Language } from '../i18n';

export interface SavedGoogleProfileHint {
  email: string;
  displayName?: string;
  photoURL?: string;
}

interface GoogleAuthGateProps {
  brandTitle: string;
  customLogoUrl: string | null;
  isLoading: boolean;
  isSigningIn: boolean;
  authError: string | null;
  savedProfile: SavedGoogleProfileHint | null;
  onSignIn: (options?: { loginHint?: string; selectAccount?: boolean }) => Promise<void>;
  language: Language;
  onChangeLanguage: (lang: Language) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

const GoogleLogoIcon: React.FC<{ className?: string }> = ({ className = 'h-5 w-5 shrink-0' }) => (
  <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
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
);

export const GoogleAuthGate: React.FC<GoogleAuthGateProps> = ({
  brandTitle,
  customLogoUrl,
  isLoading,
  isSigningIn,
  authError,
  savedProfile,
  onSignIn,
  language,
  onChangeLanguage,
  theme,
  onToggleTheme,
}) => {
  const loc = language === 'uk' ? 'uk' : language === 'es' ? 'es' : 'en';
  const isUnauthorizedDomain = Boolean(authError && authError.includes('unauthorized-domain'));
  const isNotConfigured = authError === 'firebase/not-configured';
  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';

  const copy = {
    uk: {
      checking: 'Перевірка збереженої сесії...',
      subtitle: 'Агрохімічний калькулятор систем живлення та фертигації',
      heading: 'Вхід до калькулятора',
      description:
        'Натисніть кнопку нижче, щоб миттєво увійти через профіль Google, вже збережений у вашому браузері — без введення логіна та пароля.',
      button: 'Увійти з Google',
      continueAs: 'Продовжити з Google як',
      switchAccount: 'Увійти під іншим акаунтом Google',
      signingIn: 'Виконується вхід...',
      securityNote:
        'Вхід зберігається у браузері автоматично — повторно авторизуватися при наступних візитах не знадобиться.',
      notConfiguredTitle: 'Авторизацію Google ще не налаштовано для цього середовища.',
      notConfiguredHint:
        'Перевірте змінні оточення VITE_FIREBASE_* у налаштуваннях деплою та перезапустіть збірку.',
      unauthorizedTitle: `Домен «${currentHost}» не додано до Authorized domains у Firebase.`,
      unauthorizedHint:
        'Додайте цей домен у Firebase Console → Authentication → Settings → Authorized domains, після чого вхід запрацює.',
      openFirebase: 'Відкрити налаштування Firebase Auth ↗',
      darkMode: 'Нічний режим',
      lightMode: 'Денний режим',
    },
    es: {
      checking: 'Verificando sesión guardada...',
      subtitle: 'Calculadora agroquímica de nutrición y fertirrigación',
      heading: 'Acceso a la calculadora',
      description:
        'Haz clic abajo para entrar con la cuenta de Google ya guardada en tu navegador, sin escribir usuario ni contraseña.',
      button: 'Iniciar sesión con Google',
      continueAs: 'Continuar con Google como',
      switchAccount: 'Usar otra cuenta de Google',
      signingIn: 'Iniciando sesión...',
      securityNote:
        'Tu sesión permanece guardada automáticamente en el navegador para futuras visitas.',
      notConfiguredTitle: 'La autenticación con Google aún no está configurada.',
      notConfiguredHint:
        'Configura las variables de entorno VITE_FIREBASE_* y vuelve a desplegar la aplicación.',
      unauthorizedTitle: `El dominio "${currentHost}" no está autorizado en Firebase.`,
      unauthorizedHint:
        'Añade este dominio en Firebase Console → Authentication → Settings → Authorized domains.',
      openFirebase: 'Abrir configuración de Firebase Auth ↗',
      darkMode: 'Modo nocturno',
      lightMode: 'Modo claro',
    },
    en: {
      checking: 'Restoring saved session...',
      subtitle: 'Agrochemical Fertilizer & Fertigation Calculator',
      heading: 'Sign in to continue',
      description:
        'Click below to sign in using the Google profile already saved in your browser — no email or password entry required.',
      button: 'Sign in with Google',
      continueAs: 'Continue with Google as',
      switchAccount: 'Use another Google account',
      signingIn: 'Signing in...',
      securityNote:
        'Your session stays saved in this browser automatically so you will not need to sign in again.',
      notConfiguredTitle: 'Google authentication is not configured for this deployment.',
      notConfiguredHint:
        'Configure the VITE_FIREBASE_* environment variables and redeploy.',
      unauthorizedTitle: `Domain "${currentHost}" is not in Firebase Authorized domains.`,
      unauthorizedHint:
        'Add this hostname under Firebase Console → Authentication → Settings → Authorized domains.',
      openFirebase: 'Open Firebase Auth settings ↗',
      darkMode: 'Dark mode',
      lightMode: 'Light mode',
    },
  }[loc];

  const savedInitial = savedProfile
    ? (savedProfile.displayName || savedProfile.email).slice(0, 1).toUpperCase()
    : '';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col transition-colors duration-150">
      {/* Top minimal utility bar */}
      <header className="w-full max-w-5xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          {customLogoUrl ? (
            <img
              src={customLogoUrl}
              alt=""
              className="h-9 w-9 rounded-xl object-cover border border-slate-200 dark:border-slate-800 shrink-0"
            />
          ) : (
            <span className="h-9 w-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
              <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2L4 5.5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5.5L12 2zm3.2 7.2c-.3 2.5-1.7 4.4-4.2 5-.4.1-.8-.3-.7-.7.6-2.5 2.5-3.9 4.9-4.3z" />
              </svg>
            </span>
          )}
          <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 truncate">
            {brandTitle}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            title={theme === 'dark' ? copy.lightMode : copy.darkMode}
            aria-label={theme === 'dark' ? copy.lightMode : copy.darkMode}
            className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-amber-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {theme === 'dark' ? (
              <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
              </svg>
            ) : (
              <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
              </svg>
            )}
          </button>

          <select
            aria-label="Language"
            value={language}
            onChange={(e) => onChangeLanguage(e.target.value as Language)}
            className="px-2.5 py-1.5 text-xs font-bold uppercase bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-700 focus:outline-none cursor-pointer"
          >
            <option value="uk">UA</option>
            <option value="en">EN</option>
            <option value="es">ES</option>
          </select>
        </div>
      </header>

      {/* Center authentication card */}
      <main className="flex-1 flex items-center justify-center px-4 py-10">
        {isLoading ? (
          <div className="flex flex-col items-center gap-3 text-slate-600 dark:text-slate-300">
            <span className="h-8 w-8 rounded-full border-2 border-emerald-600/25 border-t-emerald-600 animate-spin" />
            <span className="text-sm font-medium">{copy.checking}</span>
          </div>
        ) : (
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
            <div className="h-1.5 bg-emerald-600" />
            <div className="p-7 sm:p-8 space-y-6">
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  {copy.subtitle}
                </p>
                <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                  {copy.heading}
                </h1>
                <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  {copy.description}
                </p>
              </div>

              {isNotConfigured ? (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
                  <p className="font-semibold">{copy.notConfiguredTitle}</p>
                  <p>{copy.notConfiguredHint}</p>
                </div>
              ) : isUnauthorizedDomain ? (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
                  <p className="font-semibold">{copy.unauthorizedTitle}</p>
                  <p>{copy.unauthorizedHint}</p>
                  {FIREBASE_PROJECT_ID && (
                    <a
                      href={`https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/settings`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-block font-semibold text-emerald-700 dark:text-emerald-400 hover:underline pt-0.5"
                    >
                      {copy.openFirebase}
                    </a>
                  )}
                </div>
              ) : authError ? (
                <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 text-xs text-rose-800 dark:text-rose-200 break-words">
                  {authError}
                </div>
              ) : null}

              {savedProfile ? (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={isSigningIn || isNotConfigured}
                    onClick={() => void onSignIn({ loginHint: savedProfile.email })}
                    className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-emerald-500 dark:hover:border-emerald-500 text-slate-900 dark:text-slate-100 disabled:opacity-60 transition-colors shadow-xs cursor-pointer text-left"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {savedProfile.photoURL ? (
                        <img
                          src={savedProfile.photoURL}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="h-8 w-8 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                        />
                      ) : (
                        <span className="h-8 w-8 rounded-full bg-emerald-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
                          {savedInitial}
                        </span>
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {isSigningIn
                            ? copy.signingIn
                            : `${copy.continueAs} ${savedProfile.displayName || savedProfile.email}`}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {savedProfile.email}
                        </div>
                      </div>
                    </div>
                    {isSigningIn ? (
                      <span className="h-4 w-4 rounded-full border-2 border-emerald-600 border-t-transparent animate-spin shrink-0" />
                    ) : (
                      <GoogleLogoIcon />
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={isSigningIn || isNotConfigured}
                    onClick={() => void onSignIn({ selectAccount: true })}
                    className="w-full py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {copy.switchAccount}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isSigningIn || isNotConfigured}
                  onClick={() => void onSignIn()}
                  className="w-full flex items-center justify-center gap-3 px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/80 hover:border-emerald-500 dark:hover:border-emerald-500 text-slate-900 dark:text-slate-100 disabled:opacity-60 font-semibold text-sm transition-colors shadow-xs cursor-pointer"
                >
                  {isSigningIn ? (
                    <span className="h-4 w-4 rounded-full border-2 border-emerald-600 border-t-transparent animate-spin" />
                  ) : (
                    <GoogleLogoIcon />
                  )}
                  <span>{isSigningIn ? copy.signingIn : copy.button}</span>
                </button>
              )}

              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-start gap-2 text-xs text-slate-500 dark:text-slate-400">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
                  />
                </svg>
                <span>{copy.securityNote}</span>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
