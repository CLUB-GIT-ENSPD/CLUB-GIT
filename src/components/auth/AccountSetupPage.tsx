import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { apiRequest } from '../../lib/api';
import { AlertCircle, CheckCircle2, KeyRound } from 'lucide-react';

export const AccountSetupPage: React.FC = () => {
  const { navigate } = useApp();
  const token = new URLSearchParams(window.location.search).get('token') || '';
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [complete, setComplete] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!token) {
      setError('Lien de configuration invalide. Demandez un nouveau lien à l’administration.');
      return;
    }
    if (password !== confirmation) {
      setError('Les mots de passe ne correspondent pas.');
      return;
    }

    setLoading(true);
    try {
      await apiRequest('/setup-account', {
        method: 'POST',
        body: JSON.stringify({ token, password }),
      });
      setComplete(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de configurer le compte.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-md mx-auto py-4 sm:py-8">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-7 space-y-5">
        {complete ? (
          <div className="text-center py-4 space-y-4">
            <div className="w-12 h-12 rounded-full bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900 dark:text-white">Compte activé</h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Votre mot de passe est enregistré. Vous pouvez maintenant vous connecter.
              </p>
            </div>
            <button
              onClick={() => navigate('/login')}
              className="min-h-[42px] px-5 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-semibold"
            >
              Aller à la connexion
            </button>
          </div>
        ) : (
          <>
            <div>
              <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mb-3">
                <KeyRound className="w-5 h-5" />
              </div>
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
                Configurer mon compte membre
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Choisissez un mot de passe d’au moins 12 caractères. Ce lien est à usage unique.
              </p>
            </div>

            {error && (
              <div className="p-3 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
              <label className="block">
                <span className="block font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Nouveau mot de passe</span>
                <input
                  type="password"
                  required
                  minLength={12}
                  maxLength={256}
                  autoComplete="new-password"
                  value={password}
                  onChange={event => setPassword(event.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </label>
              <label className="block">
                <span className="block font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Confirmer le mot de passe</span>
                <input
                  type="password"
                  required
                  minLength={12}
                  maxLength={256}
                  autoComplete="new-password"
                  value={confirmation}
                  onChange={event => setConfirmation(event.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </label>
              <button
                type="submit"
                disabled={loading || !token}
                className="w-full min-h-[44px] rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 font-semibold flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-60 transition-opacity"
              >
                {loading ? 'Enregistrement…' : 'Activer mon compte'}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
};
