import React, { useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { Permission, Pole, Role } from '../../types';
import { apiRequest } from '../../lib/api';
import { ROLE_DEFAULT_PERMISSIONS } from '../../lib/permissions';
import { Avatar } from '../ui/Avatar';
import { AlertCircle, Check, Copy, Link2, UserPlus } from 'lucide-react';
import { PermissionChecklist } from './PermissionChecklist';

const POLES: Pole[] = [
  'Dev & Cloud',
  'IA & Data Science',
  'Réseaux & Télécoms',
  'Systèmes Embarqués',
  'Cybersécurité',
];

const LEVELS = [
  'GIT 1',
  'GIT 2',
  'GIT 3',
  'GIT 4',
  'GIT 5',
  'Télécoms 1',
  'Télécoms 2',
  'Télécoms 3',
  'Télécoms 4',
  'Télécoms 5',
];

const inputClass =
  'w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white';

interface MemberForm {
  name: string;
  email: string;
  telephone: string;
  matricule: string;
  level: string;
  filiere: string;
  pole: Pole;
  role: Role;
  permissions: Permission[];
}

const EMPTY_FORM: MemberForm = {
  name: '',
  email: '',
  telephone: '',
  matricule: '',
  level: 'GIT 1',
  filiere: 'Informatique',
  pole: 'Dev & Cloud',
  role: 'membre',
  permissions: [],
};

export const AdminInscriptionsPage: React.FC = () => {
  const { currentUser, adminInscriptions, refreshAdminData } = useApp();
  const [creatingFor, setCreatingFor] = useState<string | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [form, setForm] = useState<MemberForm>(EMPTY_FORM);
  const [manualForm, setManualForm] = useState<MemberForm>(EMPTY_FORM);
  const [setupLink, setSetupLink] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void refreshAdminData();
  }, [refreshAdminData]);

  const copySetupLink = async () => {
    const fullUrl = new URL(setupLink, window.location.origin).toString();
    try {
      await navigator.clipboard.writeText(fullUrl);
      setNotice('Lien copié. Transmettez-le au membre de manière privée.');
    } catch {
      setNotice('Copiez le lien affiché ci-dessous et transmettez-le au membre de manière privée.');
    }
  };

  const createFromApplication = async (applicationId: string) => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const result = await apiRequest<{ data: { setupUrl: string } }>(
        `/admin/inscriptions/${applicationId}/creer-compte`,
        { method: 'POST', body: JSON.stringify(form) }
      );
      setSetupLink(result.data.setupUrl);
      setForm(EMPTY_FORM);
      setCreatingFor(null);
      await refreshAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de créer le compte.');
    } finally {
      setBusy(false);
    }
  };

  const linkExistingAccount = async (applicationId: string, userId: string) => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await apiRequest(`/admin/inscriptions/${applicationId}/lier-compte`, {
        method: 'PUT',
        body: JSON.stringify({ userId }),
      });
      setNotice('La candidature a été liée au compte existant.');
      await refreshAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de lier ce compte.');
    } finally {
      setBusy(false);
    }
  };

  const createManually = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const result = await apiRequest<{ data: { setupUrl: string } }>('/admin/users', {
        method: 'POST',
        body: JSON.stringify(manualForm),
      });
      setSetupLink(result.data.setupUrl);
      setManualForm(EMPTY_FORM);
      setManualOpen(false);
      await refreshAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de créer le compte.');
    } finally {
      setBusy(false);
    }
  };

  const renderProfileFields = (
    values: MemberForm,
    update: React.Dispatch<React.SetStateAction<MemberForm>>,
    includeIdentity: boolean,
    includeFiliere = false
  ) => (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
      {includeIdentity && (
        <>
          <label className="space-y-1">
            <span className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">Nom complet</span>
            <input className={inputClass} required maxLength={120} value={values.name} onChange={e => update(prev => ({ ...prev, name: e.target.value }))} />
          </label>
          <label className="space-y-1">
            <span className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">Email</span>
            <input className={inputClass} required type="email" maxLength={180} value={values.email} onChange={e => update(prev => ({ ...prev, email: e.target.value }))} />
          </label>
          <label className="space-y-1">
            <span className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">Téléphone</span>
            <input className={inputClass} type="tel" maxLength={40} value={values.telephone} onChange={e => update(prev => ({ ...prev, telephone: e.target.value }))} />
          </label>
        </>
      )}
      <label className="space-y-1">
        <span className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">Matricule</span>
        <input className={`${inputClass} font-mono uppercase`} required maxLength={40} value={values.matricule} onChange={e => update(prev => ({ ...prev, matricule: e.target.value.toUpperCase() }))} />
      </label>
      <label className="space-y-1">
        <span className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">Niveau</span>
        <select className={inputClass} value={values.level} onChange={e => update(prev => ({ ...prev, level: e.target.value }))}>
          {LEVELS.map(level => <option key={level} value={level}>{level}</option>)}
        </select>
      </label>
      {(includeIdentity || includeFiliere) && (
        <label className="space-y-1">
          <span className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">Filière académique</span>
          <select className={inputClass} value={values.filiere} onChange={e => update(prev => ({ ...prev, filiere: e.target.value }))}>
            <option value="Informatique">Informatique</option>
            <option value="Télécoms">Télécoms</option>
          </select>
        </label>
      )}
      <label className="space-y-1">
        <span className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">Pôle</span>
        <select className={inputClass} value={values.pole} onChange={e => update(prev => ({ ...prev, pole: e.target.value as Pole }))}>
          {POLES.map(pole => <option key={pole} value={pole}>{pole}</option>)}
        </select>
      </label>
    </div>
  );

  const renderAccessFields = (
    values: MemberForm,
    update: React.Dispatch<React.SetStateAction<MemberForm>>
  ) => (
    <section className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
      <label className="block max-w-sm space-y-1">
        <span className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
          Rôle de départ
        </span>
        {currentUser?.role === 'admin' ? (
          <select
            className={inputClass}
            value={values.role}
            onChange={event => {
              const role = event.target.value as Role;
              update(previous => ({
                ...previous,
                role,
                permissions: role === 'admin' ? [] : [...ROLE_DEFAULT_PERMISSIONS[role]],
              }));
            }}
          >
            <option value="membre">Membre</option>
            <option value="chef_projet">Chef de projet</option>
            <option value="censeur">Censeur</option>
          </select>
        ) : (
          <span className="block rounded-lg bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-700 dark:text-slate-300">
            Membre
          </span>
        )}
      </label>
      {currentUser?.role === 'admin' ? (
        <PermissionChecklist
          role={values.role}
          permissions={values.permissions}
          onChange={permissions => update(previous => ({ ...previous, permissions }))}
        />
      ) : (
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Seul le président peut attribuer des rôles ou autorisations personnalisés.
        </p>
      )}
    </section>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
            Propositions de comptes ({adminInscriptions.length})
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Les candidatures non liées au portail apparaissent ici. Vérifiez l’identité et complétez le profil avant de créer l’accès.
          </p>
        </div>
        <button
          onClick={() => setManualOpen(value => !value)}
          className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-semibold inline-flex items-center justify-center gap-2"
        >
          <UserPlus className="w-4 h-4" />
          Créer manuellement
        </button>
      </div>

      {(error || notice) && (
        <div className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
          error
            ? 'border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
            : 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
        }`}>
          {error ? <AlertCircle className="w-4 h-4 shrink-0" /> : <Check className="w-4 h-4 shrink-0" />}
          <span>{error || notice}</span>
        </div>
      )}

      {setupLink && (
        <section className="rounded-2xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/70 dark:bg-indigo-950/30 p-4 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Link2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            Lien de configuration du mot de passe
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Ce lien ne s’affiche qu’à sa création, expire dans 48 heures et ne peut être utilisé qu’une fois.
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              readOnly
              aria-label="Lien de configuration à transmettre au membre"
              value={new URL(setupLink, window.location.origin).toString()}
              className={`${inputClass} font-mono`}
            />
            <button
              onClick={copySetupLink}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 shrink-0"
            >
              <Copy className="w-4 h-4" />
              Copier le lien
            </button>
          </div>
        </section>
      )}

      {manualOpen && (
        <form
          onSubmit={createManually}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4"
        >
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Créer un membre sans candidature</h3>
            <p className="text-xs text-slate-500 mt-1">Le compte reste en attente jusqu’à la configuration du mot de passe.</p>
          </div>
          {renderProfileFields(manualForm, setManualForm, true)}
          {renderAccessFields(manualForm, setManualForm)}
          <button
            type="submit"
            disabled={busy}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-semibold"
          >
            {busy ? 'Création…' : 'Créer le compte et générer un lien'}
          </button>
        </form>
      )}

      {adminInscriptions.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-2">
          <Check className="w-6 h-6 text-emerald-500 mx-auto" />
          <div className="text-sm font-semibold text-slate-900 dark:text-white">Aucune candidature à traiter</div>
          <p className="text-xs text-slate-500">Les nouvelles candidatures du site public apparaîtront ici.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {adminInscriptions.map(applicant => {
            const suggestedLevel = applicant.level
              ? `${applicant.track === 'telecoms' ? 'Télécoms' : 'GIT'} ${applicant.level}`
              : 'GIT 1';
            const matchedLevel = LEVELS.includes(suggestedLevel) ? suggestedLevel : 'GIT 1';

            return (
              <article
                key={applicant.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <Avatar name={applicant.fullName} size="md" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-sm font-bold text-slate-900 dark:text-white truncate">{applicant.fullName}</div>
                    <div className="text-xs text-slate-600 dark:text-slate-300">{applicant.email}</div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
                      {applicant.whatsapp && <span>{applicant.whatsapp}</span>}
                      {applicant.track && <span>{applicant.track === 'telecoms' ? 'Télécoms' : 'Informatique'} · niveau {applicant.level ?? '—'}</span>}
                      <span>Candidature du {new Date(applicant.submittedAt).toLocaleDateString('fr-FR')}</span>
                    </div>
                  </div>
                </div>

                {applicant.existingUser ? (
                  <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 p-3 space-y-3">
                    <p className="text-xs text-amber-800 dark:text-amber-200">
                      Compte existant correspondant à l’email : <strong>{applicant.existingUser.name}</strong>. Confirmez le lien pour retirer cette proposition.
                    </p>
                    <button
                      disabled={busy}
                      onClick={() => void linkExistingAccount(applicant.id, applicant.existingUser!.id)}
                      className="min-h-[38px] px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-60 text-white text-xs font-semibold"
                    >
                      Lier au compte existant
                    </button>
                  </div>
                ) : (
                  <>
                    {creatingFor === applicant.id && (
                      <div className="space-y-3">
                        <p className="text-xs text-slate-500">
                          Le nom et l’email proviennent de la candidature. Vérifiez les informations et complétez le profil membre.
                        </p>
                        {renderProfileFields(
                          form,
                          setForm,
                          false,
                          !applicant.track
                        )}
                        {renderAccessFields(form, setForm)}
                      </div>
                    )}
                    <div className="flex flex-wrap justify-end gap-2">
                      {creatingFor === applicant.id ? (
                        <>
                          <button
                            disabled={busy}
                            onClick={() => setCreatingFor(null)}
                            className="min-h-[38px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300"
                          >
                            Annuler
                          </button>
                          <button
                            disabled={busy}
                            onClick={() => void createFromApplication(applicant.id)}
                            className="min-h-[38px] px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-semibold"
                          >
                            {busy ? 'Création…' : 'Créer le compte'}
                          </button>
                        </>
                      ) : (
                        <button
                          onClick={() => {
                            setForm({
                              ...EMPTY_FORM,
                              level: matchedLevel,
                              filiere: applicant.track === 'telecoms' ? 'Télécoms' : 'Informatique',
                            });
                            setCreatingFor(applicant.id);
                            setError(null);
                          }}
                          className="min-h-[38px] px-3 py-2 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-semibold"
                        >
                          Proposer la création du compte
                        </button>
                      )}
                    </div>
                  </>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
