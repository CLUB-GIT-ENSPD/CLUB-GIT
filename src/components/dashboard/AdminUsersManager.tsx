import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { Permission, Role, UserStatus } from '../../types';
import { Avatar } from '../ui/Avatar';
import { apiRequest } from '../../lib/api';
import { Copy, Link2, Trash2 } from 'lucide-react';
import { PermissionChecklist } from '../admin/PermissionChecklist';

interface AdminUsersManagerProps {
  readOnly?: boolean;
}

export const AdminUsersManager: React.FC<AdminUsersManagerProps> = ({ readOnly = false }) => {
  const {
    currentUser,
    adminUsers,
    directoryUsers,
    fetchAdminUsers,
    updateUserRole,
    updateUserPermissions,
    updateUserStatus,
    adjustUserPoints,
    deleteUser,
    showToast,
  } = useApp();

  const isAdmin = !readOnly && currentUser?.role === 'admin';
  const canManageMembers = isAdmin || Boolean(currentUser?.permissions?.includes('manage_members'));
  const canManagePoints = isAdmin || Boolean(currentUser?.permissions?.includes('manage_points'));
  const [filterPole, setFilterPole] = useState<string>('Tous');
  const [filterRole, setFilterRole] = useState<string>('');
  const [filterStatus, setFilterStatus] = useState<string>('');
  const [setupLinks, setSetupLinks] = useState<Record<string, string>>({});
  const [editingPermissionsFor, setEditingPermissionsFor] = useState<string | null>(null);
  const [permissionDraft, setPermissionDraft] = useState<Permission[]>([]);

  useEffect(() => {
    if (canManageMembers || canManagePoints) {
      fetchAdminUsers(filterRole, filterStatus);
    }
  }, [canManageMembers, canManagePoints, filterRole, filterStatus, fetchAdminUsers]);

  const sourceUsers = canManageMembers || canManagePoints ? adminUsers : directoryUsers;
  const tableColumnCount =
    5 + Number(canManageMembers) + Number(canManageMembers || canManagePoints);
  const poles = ['Tous', 'Dev & Cloud', 'IA & Data Science', 'Réseaux & Télécoms', 'Systèmes Embarqués', 'Cybersécurité'];

  const filtered = filterPole === 'Tous'
    ? sourceUsers
    : sourceUsers.filter(u => u.pole === filterPole);

  const regenerateSetupLink = async (userId: string) => {
    if (!window.confirm('Le lien précédent cessera de fonctionner. Générer un nouveau lien de configuration ?')) return;
    try {
      const result = await apiRequest<{ data: { setupUrl: string } }>(
        `/admin/users/${userId}/setup-link`,
        { method: 'POST' }
      );
      setSetupLinks(prev => ({ ...prev, [userId]: result.data.setupUrl }));
      showToast('Nouveau lien de configuration généré', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Impossible de générer le lien', 'warning');
    }
  };

  const copySetupLink = async (userId: string) => {
    const setupUrl = setupLinks[userId];
    if (!setupUrl) return;
    try {
      await navigator.clipboard.writeText(new URL(setupUrl, window.location.origin).toString());
      showToast('Lien copié. Transmettez-le au membre de manière privée.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Impossible de copier le lien', 'warning');
    }
  };

  const savePermissions = async (userId: string) => {
    const updated = await updateUserPermissions(userId, permissionDraft);
    if (updated) {
      setEditingPermissionsFor(null);
    }
  };

  const roleLabels: Record<Role, string> = {
    membre: 'Membre',
    chef_projet: 'Chef de projet',
    censeur: 'Censeur',
    admin: 'Président',
  };

  const statusLabels: Record<UserStatus, string> = {
    actif: 'Actif',
    en_attente: 'En attente',
    suspendu: 'Suspendu',
    renvoye: 'Renvoyé',
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
            {canManageMembers || canManagePoints ? `Gestion des utilisateurs (${filtered.length})` : `Annuaire des membres (${filtered.length})`}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {canManageMembers || canManagePoints
              ? 'Attribution des rôles, gestion des statuts et ajustement des points XP.'
              : 'Liste en lecture seule des membres actifs du club par pôle.'}
          </p>
        </div>

        {(canManageMembers || canManagePoints) && (
          <div className="flex items-center gap-2">
            <select
              aria-label="Filtrer par rôle"
              value={filterRole}
              onChange={(e) => setFilterRole(e.target.value)}
              className="min-h-[38px] text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
            >
              <option value="">Tous les rôles</option>
              <option value="membre">Membre</option>
              <option value="chef_projet">Chef de projet</option>
              <option value="censeur">Censeur</option>
              {isAdmin && <option value="admin">Président</option>}
            </select>

            <select
              aria-label="Filtrer par statut"
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="min-h-[38px] text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
            >
              <option value="">Tous les statuts</option>
              <option value="actif">Actif</option>
              <option value="en_attente">En attente</option>
              <option value="suspendu">Suspendu</option>
              <option value="renvoye">Renvoyé</option>
            </select>
          </div>
        )}
      </div>

      {/* Filter by pole */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
        {poles.map(p => (
          <button
            key={p}
            onClick={() => setFilterPole(p)}
            className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              filterPole === p
                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-950'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800'
            }`}
          >
            {p}
          </button>
        ))}
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/50 text-slate-500 uppercase font-mono border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-3 px-4">Membre</th>
                <th className="py-3 px-4 hidden sm:table-cell">Pôle</th>
                <th className="py-3 px-4">Rôle</th>
                {canManageMembers && <th className="py-3 px-4">Statut</th>}
                <th className="py-3 px-4 text-center hidden md:table-cell">Assiduité</th>
                <th className="py-3 px-4 text-right">Points</th>
                {(canManageMembers || canManagePoints) && <th className="py-3 px-4 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map(user => (
                <tr key={user.id}>
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2.5">
                      <Avatar name={user.name} size="sm" />
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 dark:text-white truncate">
                          {user.name}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 truncate">
                          {user.matricule} · {user.level}
                        </div>
                      </div>
                    </div>
                  </td>

                  <td className="py-3 px-4 hidden sm:table-cell text-slate-700 dark:text-slate-300">
                    {user.pole}
                  </td>

                  <td className="py-3 px-4">
                    {isAdmin ? (
                      user.id === currentUser?.id ? (
                        <span className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
                          {roleLabels[user.role]}
                        </span>
                      ) : <select
                        aria-label={`Rôle de ${user.name}`}
                        value={user.role}
                        onChange={(e) => updateUserRole(user.id, e.target.value as Role)}
                        className="min-h-[34px] text-xs px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 font-mono text-slate-800 dark:text-slate-200"
                      >
                        <option value="membre">Membre</option>
                        <option value="chef_projet">Chef de projet</option>
                        <option value="censeur">Censeur</option>
                        {user.role === 'admin' && <option value="admin">Président</option>}
                      </select>
                    ) : (
                      <span className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
                        {roleLabels[user.role]}
                      </span>
                    )}
                  </td>

                  {canManageMembers && (
                    <td className="py-3 px-4">
                      <select
                        aria-label={`Statut de ${user.name}`}
                        value={user.status || 'actif'}
                        onChange={(e) => updateUserStatus(user.id, e.target.value as UserStatus)}
                        className="min-h-[34px] text-xs px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 font-mono text-slate-800 dark:text-slate-200"
                      >
                        {(['actif', 'en_attente', 'suspendu', 'renvoye'] as UserStatus[]).map(st => (
                          <option key={st} value={st}>{statusLabels[st]}</option>
                        ))}
                      </select>
                    </td>
                  )}

                  <td className="py-3 px-4 text-center hidden md:table-cell font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {user.attendanceRate}%
                  </td>

                  <td className="py-3 px-4 text-right font-mono font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
                    {user.points} pts
                  </td>

                  {(canManageMembers || canManagePoints) && (
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-1">
                      {canManagePoints && <button
                        onClick={() => adjustUserPoints(user.id, 50)}
                        className="min-h-[32px] px-2 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 rounded hover:bg-emerald-100"
                      >
                        +50
                      </button>}
                      {canManagePoints && <button
                        onClick={() => adjustUserPoints(user.id, -20)}
                        className="min-h-[32px] px-2 py-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 rounded hover:bg-amber-100"
                      >
                        -20
                      </button>}
                      {isAdmin && user.role !== 'admin' && (
                        <button
                          onClick={() => {
                            setEditingPermissionsFor(editingPermissionsFor === user.id ? null : user.id);
                            setPermissionDraft(user.permissions || []);
                          }}
                          className="min-h-[32px] px-2 py-1 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 rounded hover:bg-indigo-100"
                        >
                          Autorisations
                        </button>
                      )}
                      {canManageMembers && user.id !== currentUser?.id && (
                        <button
                          onClick={() => deleteUser(user.id)}
                          aria-label={`Supprimer ${user.name}`}
                          className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded align-middle"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {canManageMembers && user.status === 'en_attente' && user.hasPassword === false && (
                        <div className="mt-2 flex flex-col items-end gap-1">
                          <button
                            onClick={() => void regenerateSetupLink(user.id)}
                            className="min-h-[32px] px-2 py-1 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 rounded hover:bg-indigo-100 inline-flex items-center gap-1"
                          >
                            <Link2 className="w-3 h-3" />
                            Nouveau lien
                          </button>
                          {setupLinks[user.id] && (
                            <>
                              <input
                                readOnly
                                aria-label={`Lien de configuration pour ${user.name}`}
                                value={new URL(setupLinks[user.id], window.location.origin).toString()}
                                className="w-56 min-h-[30px] px-2 py-1 text-[10px] font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300"
                              />
                              <button
                                onClick={() => void copySetupLink(user.id)}
                                className="min-h-[30px] px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded inline-flex items-center gap-1"
                              >
                                <Copy className="w-3 h-3" />
                                Copier le lien
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </td>
                  )}
                </tr>
              ))}
              {filtered.map(user => editingPermissionsFor === user.id && (
                <tr key={`${user.id}-permissions`}>
                  <td colSpan={tableColumnCount} className="bg-slate-50/70 dark:bg-slate-950/40 p-4">
                    <div className="space-y-4">
                      <PermissionChecklist
                        role={user.role}
                        permissions={permissionDraft}
                        onChange={setPermissionDraft}
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          onClick={() => setEditingPermissionsFor(null)}
                          className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs"
                        >
                          Annuler
                        </button>
                        <button
                          onClick={() => void savePermissions(user.id)}
                          className="min-h-[36px] px-3 rounded-lg bg-indigo-600 text-white text-xs font-semibold"
                        >
                          Enregistrer les autorisations
                        </button>
                      </div>
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={tableColumnCount} className="py-8 text-center text-slate-400">
                    Aucun utilisateur trouvé pour ce filtre.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
