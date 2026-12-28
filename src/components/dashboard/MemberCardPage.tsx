import React from 'react';
import { CreditCard } from 'lucide-react';
import { useApp } from '../../context/AppContext';

export const MemberCardPage: React.FC = () => {
  const { currentUser } = useApp();

  if (!currentUser) return null;

  return (
    <div className="space-y-5">
      <header>
        <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
          Ma carte de membre
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Votre carte virtuelle personnelle du Club GIT ENSPD.
        </p>
      </header>

      <article
        aria-label={`Carte de membre de ${currentUser.name}`}
        className="relative isolate mx-auto w-full max-w-3xl overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 p-5 text-white shadow-xl shadow-slate-900/15 sm:p-8"
      >
        <div aria-hidden="true" className="absolute -right-20 -top-24 -z-10 h-72 w-72 rounded-full border-[36px] border-white/[0.04]" />
        <div aria-hidden="true" className="absolute -bottom-36 right-24 -z-10 h-72 w-72 rounded-full border-[28px] border-indigo-300/[0.06]" />

        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white text-xs font-black tracking-wider text-slate-950">
              GIT
            </div>
            <div>
              <p className="text-sm font-bold tracking-wide">CLUB GIT</p>
              <p className="text-[11px] text-slate-300">ENSPD · Douala</p>
            </div>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-indigo-100">
            <CreditCard className="h-3.5 w-3.5" />
            Membre
          </div>
        </div>

        <div className="mt-9 sm:mt-12">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-indigo-200/75">
            Nom complet
          </p>
          <h3 className="mt-1 break-words text-2xl font-bold tracking-tight sm:text-3xl">
            {currentUser.name}
          </h3>
        </div>

        <dl className="mt-7 grid grid-cols-2 gap-x-5 gap-y-5 border-t border-white/15 pt-5 sm:grid-cols-3 sm:gap-x-8">
          <div className="min-w-0">
            <dt className="text-[9px] font-semibold uppercase tracking-[0.16em] text-slate-300">
              Matricule
            </dt>
            <dd className="mt-1 break-words font-mono text-sm font-semibold tracking-wide text-white">
              {currentUser.matricule}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-[9px] font-semibold uppercase tracking-[0.16em] text-slate-300">
              Filière
            </dt>
            <dd className="mt-1 break-words text-sm font-semibold text-white">
              {currentUser.filiere || 'Non renseignée'}
            </dd>
          </div>
          <div className="min-w-0 col-span-2 sm:col-span-1">
            <dt className="text-[9px] font-semibold uppercase tracking-[0.16em] text-slate-300">
              Niveau
            </dt>
            <dd className="mt-1 break-words text-sm font-semibold text-white">
              {currentUser.level}
            </dd>
          </div>
        </dl>
      </article>

      {!currentUser.filiere && (
        <p className="mx-auto max-w-3xl text-xs text-slate-500 dark:text-slate-400">
          La filière de votre ancien compte n’est pas renseignée. Contactez un administrateur pour la mettre à jour.
        </p>
      )}
    </div>
  );
};
