import React from 'react';
import { useApp } from '../../context/AppContext';
import { ArrowLeft, UserCheck } from 'lucide-react';

export const RegisterPage: React.FC = () => {
  const { navigate } = useApp();

  return (
    <div className="max-w-lg mx-auto py-4 sm:py-6">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-7 space-y-5">
        <div className="w-12 h-12 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
          <UserCheck className="w-6 h-6" />
        </div>
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
            Accès membre sur invitation
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
            Les candidatures sont envoyées depuis le formulaire public du Club GIT. Après vérification, l’administration crée le compte et transmet un lien privé pour choisir un mot de passe. La création de compte libre est désactivée.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => navigate('/login')}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-semibold"
          >
            Se connecter
          </button>
          <button
            onClick={() => navigate('/')}
            className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Accueil visiteur
          </button>
        </div>
      </div>
    </div>
  );
};
