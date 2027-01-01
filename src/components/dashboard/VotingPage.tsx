import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, LockKeyhole, Plus, Vote } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { hasPermission } from '../../lib/permissions';
import { apiRequest } from '../../lib/api';
import type { BlindVoteCredential, BlindVoteRequest } from '../../lib/votingCrypto';

type ElectionStatus = 'upcoming' | 'open' | 'closed';

interface Election {
  id: string;
  title: string;
  description: string;
  options: string[];
  opensAt: string;
  closesAt: string;
  status: ElectionStatus;
  publicKey: JsonWebKey;
  credentialIssued: boolean;
  results?: { label: string; votes: number }[];
  totalVotes?: number;
}

interface PendingVote {
  request: BlindVoteRequest;
  credential?: BlindVoteCredential;
  choiceIndex: number;
}

const fieldClass =
  'w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white';

const pendingStorageKey = (electionId: string) => `club_git_vote_pending_${electionId}`;
const receivedStorageKey = (electionId: string) => `club_git_vote_received_${electionId}`;

function localDateTimeValue(date: Date): string {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function readPendingVotes(): Record<string, PendingVote> {
  const pending: Record<string, PendingVote> = {};
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (!key?.startsWith('club_git_vote_pending_')) continue;
    try {
      const value = localStorage.getItem(key);
      if (value) pending[key.slice('club_git_vote_pending_'.length)] = JSON.parse(value) as PendingVote;
    } catch {
      localStorage.removeItem(key);
    }
  }
  return pending;
}

async function submitAnonymousBallot(
  electionId: string,
  credential: BlindVoteCredential,
  choiceIndex: number
): Promise<void> {
  const response = await fetch(`/api/votes/${electionId}/ballots`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    body: JSON.stringify({
      preparedMessage: credential.preparedMessage,
      signature: credential.signature,
      choiceIndex,
    }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(result.message || `Le bulletin n’a pas pu être envoyé (HTTP ${response.status}).`);
  }
}

export const VotingPage: React.FC = () => {
  const { currentUser, showToast } = useApp();
  const canManageElections = hasPermission(currentUser, 'manage_elections');
  const [elections, setElections] = useState<Election[]>([]);
  const [pendingVotes, setPendingVotes] = useState<Record<string, PendingVote>>(readPendingVotes);
  const [selectedChoices, setSelectedChoices] = useState<Record<string, number>>({});
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [optionsText, setOptionsText] = useState('');
  const [opensAt, setOpensAt] = useState(() => localDateTimeValue(new Date()));
  const [closesAt, setClosesAt] = useState(() => localDateTimeValue(new Date(Date.now() + 24 * 60 * 60 * 1000)));
  const [loading, setLoading] = useState(true);
  const [busyElectionId, setBusyElectionId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshElections = async () => {
    setError(null);
    try {
      const result = await apiRequest<{ data: Election[] }>('/votes');
      setElections(result.data);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Impossible de charger les scrutins.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refreshElections();
  }, []);

  const savePendingVote = (electionId: string, pending: PendingVote) => {
    localStorage.setItem(pendingStorageKey(electionId), JSON.stringify(pending));
    setPendingVotes(previous => ({ ...previous, [electionId]: pending }));
  };

  const clearPendingVote = (electionId: string) => {
    localStorage.removeItem(pendingStorageKey(electionId));
    setPendingVotes(previous => {
      const next = { ...previous };
      delete next[electionId];
      return next;
    });
  };

  const createElection = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setBusyElectionId('create');
    try {
      await apiRequest('/admin/votes', {
        method: 'POST',
        body: JSON.stringify({
          title,
          description,
          options: optionsText.split(/\r?\n/).map(option => option.trim()).filter(Boolean),
          opensAt: new Date(opensAt).toISOString(),
          closesAt: new Date(closesAt).toISOString(),
        }),
      });
      setTitle('');
      setDescription('');
      setOptionsText('');
      await refreshElections();
      showToast('Scrutin créé.', 'success');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Impossible de créer le scrutin.');
    } finally {
      setBusyElectionId(null);
    }
  };

  const closeElection = async (election: Election) => {
    if (!window.confirm(`Clôturer le scrutin « ${election.title} » ? Cette action est définitive.`)) return;
    setError(null);
    setBusyElectionId(election.id);
    try {
      await apiRequest(`/admin/votes/${election.id}/close`, { method: 'POST' });
      await refreshElections();
      showToast('Scrutin clôturé. Les résultats sont maintenant disponibles.', 'success');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Impossible de clôturer le scrutin.');
    } finally {
      setBusyElectionId(null);
    }
  };

  const castVote = async (election: Election) => {
    const existing = pendingVotes[election.id];
    const choiceIndex = existing?.choiceIndex ?? selectedChoices[election.id];
    if (!Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex >= election.options.length) {
      setError('Choisissez une option avant de voter.');
      return;
    }

    setError(null);
    setBusyElectionId(election.id);
    try {
      const { createBlindVoteRequest, finalizeBlindVoteRequest, decodeBase64Url } =
        await import('../../lib/votingCrypto');
      let pending = existing;
      if (!pending) {
        const request = await createBlindVoteRequest(election.id, election.publicKey);
        pending = { request, choiceIndex };
        savePendingVote(election.id, pending);
      }

      let credential = pending.credential;
      if (!credential) {
        const signed = await apiRequest<{ blindSignature: string }>(
          `/votes/${election.id}/credentials/blind-sign`,
          {
            method: 'POST',
            body: JSON.stringify({ blindedMessage: pending.request.blindedMessage }),
          }
        );
        credential = await finalizeBlindVoteRequest(
          election.publicKey,
          pending.request,
          decodeBase64Url(signed.blindSignature)
        );
        pending = { ...pending, credential };
        savePendingVote(election.id, pending);
      }

      await submitAnonymousBallot(election.id, credential, pending.choiceIndex);
      clearPendingVote(election.id);
      localStorage.setItem(receivedStorageKey(election.id), 'yes');
      setSelectedChoices(previous => {
        const next = { ...previous };
        delete next[election.id];
        return next;
      });
      await refreshElections();
      showToast('Votre bulletin anonyme a été reçu.', 'success');
    } catch (requestError) {
      setError(requestError instanceof Error
        ? requestError.message
        : 'Le vote n’a pas abouti. Vous pouvez réessayer depuis ce navigateur.');
    } finally {
      setBusyElectionId(null);
    }
  };

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white inline-flex items-center gap-2">
          <Vote className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
          Scrutins du club
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Réservés aux membres actifs. Votre bulletin n’est pas enregistré avec votre compte.
        </p>
      </header>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 p-3 text-xs text-rose-700 dark:text-rose-300">
          <AlertCircle className="w-4 h-4 inline mr-2" />
          {error}
        </div>
      )}

      {canManageElections && (
        <form onSubmit={event => void createElection(event)} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white inline-flex items-center gap-2">
            <Plus className="w-4 h-4" />
            Créer un scrutin
          </h2>
          <input
            required
            minLength={4}
            maxLength={180}
            className={fieldClass}
            placeholder="Question du scrutin"
            value={title}
            onChange={event => setTitle(event.target.value)}
          />
          <textarea
            maxLength={1200}
            rows={2}
            className={fieldClass}
            placeholder="Description ou consignes (facultatif)"
            value={description}
            onChange={event => setDescription(event.target.value)}
          />
          <textarea
            required
            rows={4}
            className={fieldClass}
            placeholder={'Une option par ligne (2 à 12 choix)\nOption A\nOption B'}
            value={optionsText}
            onChange={event => setOptionsText(event.target.value)}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Ouverture
              <input required type="datetime-local" className={fieldClass} value={opensAt} onChange={event => setOpensAt(event.target.value)} />
            </label>
            <label className="space-y-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Clôture
              <input required type="datetime-local" className={fieldClass} value={closesAt} onChange={event => setClosesAt(event.target.value)} />
            </label>
          </div>
          <button
            type="submit"
            disabled={busyElectionId === 'create'}
            className="min-h-[40px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-semibold"
          >
            {busyElectionId === 'create' ? 'Création…' : 'Créer le scrutin'}
          </button>
        </form>
      )}

      {loading ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500">
          Chargement des scrutins…
        </div>
      ) : elections.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
          Rien pour le moment.
        </div>
      ) : (
        <div className="space-y-4">
          {elections.map(election => {
            const pending = pendingVotes[election.id];
            const locallyReceived = localStorage.getItem(receivedStorageKey(election.id)) === 'yes';
            const maxVotes = Math.max(1, ...(election.results || []).map(result => result.votes));
            const statusLabel = election.status === 'open'
              ? 'En cours'
              : election.status === 'upcoming'
                ? 'À venir'
                : 'Clôturé';

            return (
              <article key={election.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1">
                    <span className={`inline-flex rounded-full px-2 py-1 text-[10px] font-semibold ${
                      election.status === 'open'
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                    }`}>{statusLabel}</span>
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white">{election.title}</h2>
                    {election.description && <p className="text-xs text-slate-600 dark:text-slate-400">{election.description}</p>}
                    <p className="text-[11px] text-slate-500">
                      Du {new Date(election.opensAt).toLocaleString('fr-FR')} au {new Date(election.closesAt).toLocaleString('fr-FR')}
                    </p>
                  </div>
                  {canManageElections && election.status !== 'closed' && (
                    <button
                      onClick={() => void closeElection(election)}
                      disabled={busyElectionId === election.id}
                      className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 disabled:opacity-60"
                    >
                      Clôturer
                    </button>
                  )}
                </div>

                {election.status === 'open' && locallyReceived ? (
                  <p className="rounded-xl bg-emerald-50 dark:bg-emerald-950/30 p-3 text-xs text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4" />
                    Votre bulletin anonyme a été reçu.
                  </p>
                ) : election.status === 'open' && election.credentialIssued && !pending ? (
                  <p className="rounded-xl bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-800 dark:text-amber-200">
                    Un droit de vote a déjà été émis pour votre compte. Le serveur ne peut pas vérifier s’il a été utilisé sans relier votre identité au bulletin. Reprenez le vote dans le navigateur où vous l’avez commencé.
                  </p>
                ) : election.status === 'open' ? (
                  <div className="space-y-3">
                    <fieldset disabled={Boolean(pending)} className="space-y-2">
                      <legend className="text-xs font-semibold text-slate-700 dark:text-slate-300">Choisissez une seule réponse</legend>
                      {election.options.map((option, index) => (
                        <label key={option} className="flex items-start gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs text-slate-700 dark:text-slate-300">
                          <input
                            type="radio"
                            name={`vote-${election.id}`}
                            checked={(pending?.choiceIndex ?? selectedChoices[election.id]) === index}
                            onChange={() => setSelectedChoices(previous => ({ ...previous, [election.id]: index }))}
                            className="mt-0.5 accent-indigo-600"
                          />
                          {option}
                        </label>
                      ))}
                    </fieldset>
                    <button
                      onClick={() => void castVote(election)}
                      disabled={busyElectionId === election.id || (!pending && selectedChoices[election.id] === undefined)}
                      className="min-h-[40px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-semibold"
                    >
                      {busyElectionId === election.id ? 'Envoi sécurisé…' : pending ? 'Reprendre et envoyer mon vote' : 'Voter anonymement'}
                    </button>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 inline-flex items-start gap-2">
                      <LockKeyhole className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                      Le jeton temporaire est conservé dans le stockage local pour reprendre après une coupure. Ne partagez pas cet appareil et ne videz pas les données de l’application avant la confirmation.
                    </p>
                  </div>
                ) : election.status === 'upcoming' ? (
                  <p className="text-xs text-slate-500">Le vote sera disponible à l’ouverture du scrutin.</p>
                ) : (
                  <div className="space-y-3">
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Résultats · {election.totalVotes || 0} bulletin{election.totalVotes === 1 ? '' : 's'}
                    </p>
                    {(election.results || []).map(result => (
                      <div key={result.label} className="space-y-1">
                        <div className="flex justify-between gap-3 text-xs text-slate-700 dark:text-slate-300">
                          <span>{result.label}</span>
                          <span className="font-mono">{result.votes}</span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-indigo-500"
                            style={{ width: `${(result.votes / maxVotes) * 100}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
        L’application ne relie pas le bulletin au compte membre. L’hébergeur peut néanmoins traiter des métadonnées réseau, comme l’adresse IP et l’heure de connexion.
      </p>
    </div>
  );
};
