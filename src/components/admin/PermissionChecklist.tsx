import React from 'react';
import { Permission, Role } from '../../types';
import { PERMISSION_OPTIONS, ROLE_DEFAULT_PERMISSIONS } from '../../lib/permissions';

interface PermissionChecklistProps {
  role: Role;
  permissions: Permission[];
  onChange: (permissions: Permission[]) => void;
  disabled?: boolean;
}

export const PermissionChecklist: React.FC<PermissionChecklistProps> = ({
  role,
  permissions,
  onChange,
  disabled = false,
}) => {
  const isSuperAdmin = role === 'admin';
  const selected = isSuperAdmin ? ROLE_DEFAULT_PERMISSIONS.admin : permissions;

  const togglePermission = (permission: Permission, checked: boolean) => {
    if (disabled || isSuperAdmin) return;
    onChange(
      checked
        ? [...new Set([...selected, permission])]
        : selected.filter(current => current !== permission)
    );
  };

  return (
    <fieldset
      disabled={disabled || isSuperAdmin}
      className="space-y-2"
    >
      <legend className="mb-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
        Autorisations par fonctionnalité
      </legend>
      {isSuperAdmin && (
        <p className="mb-3 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 p-3 text-[11px] text-indigo-700 dark:text-indigo-300">
          Le rôle Administrateur conserve tous les accès. Il est réservé au président et ne peut pas être limité depuis cette checklist.
        </p>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
        {PERMISSION_OPTIONS.map(option => (
          <label
            key={option.id}
            className={`flex items-start gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 p-3 ${
              disabled || isSuperAdmin ? 'opacity-75' : 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50'
            }`}
          >
            <input
              type="checkbox"
              checked={selected.includes(option.id)}
              disabled={disabled || isSuperAdmin}
              onChange={event => togglePermission(option.id, event.target.checked)}
              className="mt-0.5 accent-indigo-600"
            />
            <span className="min-w-0">
              <span className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                {option.label}
              </span>
              <span className="mt-0.5 block text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                {option.description}
              </span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
};
