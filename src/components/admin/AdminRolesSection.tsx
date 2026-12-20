import { useState, type FormEvent } from 'react';
import { RefreshCw, ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import type { AdminAccountRecord, AdminRole, Language } from '../../lib/commerce';

interface AdminRolesSectionProps {
  lang: Language;
  currentUserUid: string;
  currentUserEmail?: string | null;
  currentRole: AdminRole | null;
  adminAccounts: AdminAccountRecord[];
  loadingAdmins: boolean;
  busy: boolean;
  onManageAdmin: (params: {
    targetUid: string;
    targetEmail: string;
    role: AdminRole;
    action: 'upsert' | 'delete';
  }) => Promise<void>;
  onRefreshAdmins: () => Promise<void>;
}

export function AdminRolesSection({
  lang,
  currentUserUid,
  currentUserEmail,
  currentRole,
  adminAccounts,
  loadingAdmins,
  busy,
  onManageAdmin,
  onRefreshAdmins,
}: AdminRolesSectionProps) {
  const [targetUid, setTargetUid] = useState('');
  const [targetEmail, setTargetEmail] = useState('');
  const [targetRole, setTargetRole] = useState<AdminRole>('admin');
  const [pendingAction, setPendingAction] = useState<{
    targetUid: string;
    targetEmail: string;
    role: AdminRole;
    action: 'upsert' | 'delete';
    summary: string;
  } | null>(null);

  const isSuperAdmin = currentRole === 'super_admin';
  const superAdminCount = adminAccounts.filter((a) => a.role === 'super_admin').length;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!targetUid.trim() || !targetEmail.trim()) return;
    await onManageAdmin({
      targetUid: targetUid.trim(),
      targetEmail: targetEmail.trim().toLowerCase(),
      role: targetRole,
      action: 'upsert',
    });
    setTargetUid('');
    setTargetEmail('');
    setTargetRole('admin');
  }

  return (
    <div className="space-y-5">
      <div className="atelier-panel p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-sans-ui font-semibold flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>
              {lang === 'bn' ? 'অ্যাডমিন RBAC ও ভূমিকা নিয়ন্ত্রণ' : 'Role-Based Access Control'}
            </span>
          </div>
          <h2 className="font-display text-lg font-semibold text-dp-ink">
            {lang === 'bn'
              ? 'অ্যাডমিন অ্যাকাউন্ট ও সুপার অ্যাডমিন ব্যবস্থাপনা'
              : 'Admin Access & Super Admin Controls'}
          </h2>
          <p className="text-xs text-dp-ink-soft">
            Signed in as{' '}
            <span className="font-mono-num text-dp-ink font-medium">
              {currentUserEmail || currentUserUid}
            </span>{' '}
            · ID: <span className="font-mono-num text-dp-ink">{currentUserUid}</span> · Role:{' '}
            <span className="font-mono-num uppercase text-dp-accent-deep font-semibold">
              {currentRole || (loadingAdmins ? 'verifying...' : 'unavailable')}
            </span>
          </p>
        </div>
        <button
          type="button"
          disabled={loadingAdmins || busy}
          onClick={() => void onRefreshAdmins()}
          className="atelier-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 text-dp-accent-deep ${loadingAdmins ? 'animate-spin' : ''}`}
          />
          <span>Refresh List</span>
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <form
          onSubmit={handleSubmit}
          className="xl:col-span-5 atelier-panel border-dp-accent/40 p-4 sm:p-5 space-y-3.5"
        >
          <div className="border-b border-dp-ink/10 pb-2.5">
            <h3 className="font-display text-lg font-semibold text-dp-ink flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-dp-accent-deep" />
              <span>Promote / Update Admin Account</span>
            </h3>
            <p className="text-xs text-dp-ink-soft mt-1 leading-relaxed">
              Only a verified <span className="font-mono-num text-dp-ink">super_admin</span> can
              assign or update administrator roles for registered accounts.
            </p>
          </div>

          {!isSuperAdmin && (
            <div className="p-3 rounded-lg bg-dp-paper-muted border border-dp-accent/45 text-xs text-dp-ink">
              {currentRole === 'admin' ? (
                <>
                  Your account has standard <span className="font-mono-num">admin</span> privileges.
                  Role modifications require a <span className="font-mono-num">super_admin</span>.
                </>
              ) : (
                <>
                  {loadingAdmins
                    ? 'Verifying your administrator role...'
                    : 'Administrator role has not loaded yet. Click Refresh List to retry.'}
                </>
              )}
            </div>
          )}

          <div>
            <label className="block text-[11px] text-dp-ink-soft mb-1">Account User UUID</label>
            <input
              required
              disabled={!isSuperAdmin || busy}
              value={targetUid}
              onChange={(e) => setTargetUid(e.target.value)}
              placeholder="00000000-0000-0000-0000-000000000000"
              className="atelier-input text-xs py-2 font-mono-num disabled:opacity-60"
            />
          </div>

          <div>
            <label className="block text-[11px] text-dp-ink-soft mb-1">
              Registered Account Email
            </label>
            <input
              type="email"
              required
              disabled={!isSuperAdmin || busy}
              value={targetEmail}
              onChange={(e) => setTargetEmail(e.target.value)}
              placeholder="manager@example.com"
              className="atelier-input text-xs py-2 disabled:opacity-60"
            />
          </div>

          <div>
            <label className="block text-[11px] text-dp-ink-soft mb-1">Role</label>
            <select
              aria-label="Target admin role"
              disabled={!isSuperAdmin || busy}
              value={targetRole}
              onChange={(e) => setTargetRole(e.target.value as AdminRole)}
              className="atelier-input text-xs py-2 disabled:opacity-60"
            >
              <option value="manager">Manager (Operations & Orders)</option>
              <option value="admin">Admin (Catalog, Orders & CMS)</option>
              <option value="super_admin">Super Admin (Full RBAC + Admin Management)</option>
            </select>
          </div>

          <button
            type="submit"
            disabled={!isSuperAdmin || busy}
            className="atelier-btn-primary w-full py-2.5 text-xs disabled:opacity-50"
          >
            {busy ? 'Saving...' : 'Save Admin Role'}
          </button>
        </form>

        <div className="xl:col-span-7 atelier-panel overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-dp-ink/10 flex items-center justify-between">
            <h3 className="font-display text-lg font-semibold text-dp-ink">
              Authorized Administrators ({adminAccounts.length})
            </h3>
            <span className="text-xs font-mono-num text-dp-ink-soft">
              {superAdminCount} Super Admin{superAdminCount === 1 ? '' : 's'}
            </span>
          </div>

          {pendingAction && (
            <div className="mx-4 sm:mx-5 mt-3.5 p-3.5 rounded-xl bg-dp-paper-muted border border-dp-accent/55 space-y-2 text-xs text-dp-ink">
              <div className="font-semibold">Confirm Admin Access Change</div>
              <p className="leading-relaxed text-dp-ink-soft">{pendingAction.summary}</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    const next = pendingAction;
                    setPendingAction(null);
                    await onManageAdmin({
                      targetUid: next.targetUid,
                      targetEmail: next.targetEmail,
                      role: next.role,
                      action: next.action,
                    });
                  }}
                  className="atelier-btn-primary px-3.5 py-1.5 text-xs disabled:opacity-50"
                >
                  Confirm Change
                </button>
                <button
                  type="button"
                  onClick={() => setPendingAction(null)}
                  className="atelier-btn-secondary px-3.5 py-1.5 text-xs"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {adminAccounts.length === 0 ? (
            <div className="p-6 text-center text-xs text-dp-ink-soft">
              No admin accounts loaded yet.
            </div>
          ) : (
            <div className="divide-y divide-dp-ink/10">
              {adminAccounts.map((acc) => {
                const isLastSuper = acc.role === 'super_admin' && superAdminCount <= 1;
                const isSelf = acc.uid === currentUserUid;
                return (
                  <div
                    key={acc.uid}
                    className="px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-dp-paper-muted/50"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-sm text-dp-ink">
                          {acc.email || 'Admin User'}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-mono-num uppercase font-semibold ${
                            acc.role === 'super_admin'
                              ? 'bg-dp-ink text-dp-accent-dark'
                              : 'bg-dp-paper-muted text-dp-ink-soft border border-dp-ink/15'
                          }`}
                        >
                          {acc.role}
                        </span>
                        {isSelf && (
                          <span className="px-2 py-0.5 rounded bg-dp-paper-muted text-dp-accent-deep border border-dp-accent/40 text-[10px] font-semibold">
                            You
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono-num text-dp-ink-soft truncate">
                        ID: {acc.uid}
                      </div>
                    </div>

                    {isSuperAdmin && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={busy || (acc.role === 'super_admin' && isLastSuper)}
                          onClick={() =>
                            setPendingAction({
                              targetUid: acc.uid,
                              targetEmail: acc.email,
                              role: acc.role === 'super_admin' ? 'admin' : 'super_admin',
                              action: 'upsert',
                              summary:
                                acc.role === 'super_admin'
                                  ? `Demote ${acc.email || acc.uid} from Super Admin to standard Admin?`
                                  : `Promote ${acc.email || acc.uid} to Super Admin with full RBAC privileges?`,
                            })
                          }
                          className="atelier-btn-secondary px-2.5 py-1.5 text-[11px] disabled:opacity-40"
                        >
                          {acc.role === 'super_admin' ? 'Demote to Admin' : 'Make Super Admin'}
                        </button>
                        <button
                          type="button"
                          disabled={busy || isSelf || isLastSuper}
                          aria-label={`Revoke admin ${acc.email}`}
                          onClick={() =>
                            setPendingAction({
                              targetUid: acc.uid,
                              targetEmail: acc.email,
                              role: acc.role,
                              action: 'delete',
                              summary: `Permanently revoke admin access for ${acc.email || acc.uid}?`,
                            })
                          }
                          className="p-2 text-dp-ink-soft hover:text-red-600 disabled:opacity-30"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
