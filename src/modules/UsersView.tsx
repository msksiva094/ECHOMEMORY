import React, { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Shield, UserPlus, XCircle } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { parseFriendlyError } from '../lib/firebase';
import {
  createInviteCode,
  listOrgInvites,
  revokeInviteCode,
  updateMemberRoleOrStatus,
} from '../lib/orgService';
import { formatTimestamp, type InviteCode, type OrgMember, type OrgRole } from '../types/models';

export function UsersView() {
  const { activeOrg, userProfile, currentRole, members, focusedEntityId, clearFocusedEntity, pushToast } = useApp();

  const [invites, setInvites] = useState<InviteCode[]>([]);
  const [inviteRole, setInviteRole] = useState<OrgRole>('member');
  const [inviteLabel, setInviteLabel] = useState('');
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [updatingMemberId, setUpdatingMemberId] = useState<string | null>(null);
  const [highlightedMemberId, setHighlightedMemberId] = useState<string | null>(null);

  useEffect(() => {
    if (focusedEntityId) {
      setHighlightedMemberId(focusedEntityId);
      clearFocusedEntity();
    }
  }, [focusedEntityId, clearFocusedEntity]);

  const canManageInvites = currentRole === 'admin' || currentRole === 'manager';
  const canManageRoles = currentRole === 'admin';

  const loadInvites = async () => {
    if (!activeOrg || !canManageInvites) return;
    try {
      const list = await listOrgInvites(activeOrg.id);
      setInvites(list);
    } catch {
      // Ignore if role changed
    }
  };

  useEffect(() => {
    void loadInvites();
  }, [activeOrg?.id, canManageInvites]);

  const handleGenerateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg || !userProfile) return;
    setCreatingInvite(true);
    try {
      await createInviteCode({
        orgId: activeOrg.id,
        orgName: activeOrg.name,
        role: inviteRole,
        label: inviteLabel,
        actor: { uid: userProfile.uid, name: userProfile.displayName },
      });
      setInviteLabel('');
      await loadInvites();
      pushToast('success', 'Invitation code generated. Share it with your teammate.');
    } catch (err) {
      pushToast('error', parseFriendlyError(err));
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleRevoke = async (code: string) => {
    try {
      await revokeInviteCode(code);
      await loadInvites();
      pushToast('success', 'Invitation code revoked.');
    } catch (err) {
      pushToast('error', parseFriendlyError(err));
    }
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      window.setTimeout(() => setCopiedCode(null), 1800);
    } catch {
      pushToast('error', 'Failed to copy code.');
    }
  };

  const handleUpdateMember = async (member: OrgMember, nextRole: OrgRole, nextStatus: 'active' | 'suspended') => {
    if (!activeOrg || !userProfile) return;
    setUpdatingMemberId(member.userId);
    try {
      await updateMemberRoleOrStatus({
        orgId: activeOrg.id,
        memberId: member.userId,
        role: nextRole,
        status: nextStatus,
        department: member.department,
        jobTitle: member.jobTitle,
        actor: { uid: userProfile.uid, name: userProfile.displayName },
        targetName: member.displayName,
      });
      pushToast('success', `Updated ${member.displayName} (${nextRole}, ${nextStatus}).`);
    } catch (err) {
      pushToast('error', parseFriendlyError(err));
    } finally {
      setUpdatingMemberId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
          User Management &amp; RBAC
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Manage organization members, assign Admin / Manager / Member roles, and issue single-use invitation codes.
        </p>
      </div>

      {/* Role Permissions Reference */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
          <div className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            Admin
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
            Full organization control: edit organization profile, manage member roles &amp; suspension, issue/revoke
            invitations, and govern all knowledge records.
          </p>
        </div>
        <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
          <div className="text-xs font-semibold text-slate-900 dark:text-white">Manager</div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
            Can invite teammates, manage projects, approve/update decisions, reopen resolved conflicts, and curate
            memories and documents.
          </p>
        </div>
        <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
          <div className="text-xs font-semibold text-slate-900 dark:text-white">Member</div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
            Can create and edit memories, upload documents, propose decisions, run conflict scans, and query the
            grounded AI Assistant.
          </p>
        </div>
      </div>

      {/* Member Directory Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Organization Directory ({members.length})
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400 capitalize">Your role: {currentRole}</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-3 px-5">Member</th>
                <th className="py-3 px-4">Department</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Joined</th>
                {canManageRoles && <th className="py-3 px-5 text-right">Access Control</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {members.map((m) => {
                const isOrgOwner = m.userId === activeOrg?.ownerId;
                const isSelf = m.userId === userProfile?.uid;
                const isHighlighted = highlightedMemberId === m.userId;
                return (
                  <tr
                    key={m.userId}
                    onClick={() => isHighlighted && setHighlightedMemberId(null)}
                    className={
                      isHighlighted
                        ? 'bg-indigo-50/70 dark:bg-indigo-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }
                  >
                    <td className="py-3.5 px-5">
                      <div className="font-medium text-slate-900 dark:text-white">
                        {m.displayName} {isSelf ? '(You)' : ''} {isOrgOwner ? '· Owner' : ''}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">{m.jobTitle || 'Team Member'}</div>
                    </td>
                    <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300">{m.department || 'General'}</td>
                    <td className="py-3.5 px-4 capitalize font-medium text-slate-800 dark:text-slate-200">{m.role}</td>
                    <td className="py-3.5 px-4 capitalize">
                      <span
                        className={
                          m.status === 'active'
                            ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                            : 'text-red-600 dark:text-red-400 font-medium'
                        }
                      >
                        {m.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-slate-500">
                      {formatTimestamp(m.joinedAt)}
                    </td>
                    {canManageRoles && (
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        {isOrgOwner ? (
                          <span className="text-[11px] text-slate-400">Protected owner</span>
                        ) : (
                          <div className="inline-flex items-center gap-2">
                            <select
                              disabled={updatingMemberId === m.userId}
                              value={m.role}
                              onChange={(e) => void handleUpdateMember(m, e.target.value as OrgRole, m.status)}
                              className="px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                            >
                              <option value="admin">Admin</option>
                              <option value="manager">Manager</option>
                              <option value="member">Member</option>
                            </select>
                            <button
                              type="button"
                              disabled={updatingMemberId === m.userId}
                              onClick={() =>
                                void handleUpdateMember(m, m.role, m.status === 'active' ? 'suspended' : 'active')
                              }
                              className="px-2.5 py-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              {m.status === 'active' ? 'Suspend' : 'Reactivate'}
                            </button>
                          </div>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Invitation Code Management */}
      {canManageInvites && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              Organization Invitations
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Generate a single-use cryptographic invitation code. Teammates redeem it under Organization Management or
              during onboarding.
            </p>
          </div>

          <form onSubmit={handleGenerateInvite} className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-5">
              <input
                type="text"
                maxLength={160}
                value={inviteLabel}
                onChange={(e) => setInviteLabel(e.target.value)}
                placeholder="Label or recipient note (e.g., Platform Architect)"
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div className="sm:col-span-4">
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as OrgRole)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="member">Member role</option>
                <option value="manager">Manager role</option>
                {currentRole === 'admin' && <option value="admin">Admin role</option>}
              </select>
            </div>
            <div className="sm:col-span-3">
              <button
                type="submit"
                disabled={creatingInvite}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg whitespace-nowrap"
              >
                <KeyRound className="w-4 h-4" />
                {creatingInvite ? 'Generating...' : 'Create code'}
              </button>
            </div>
          </form>

          {invites.length > 0 && (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800 pt-2">
              {invites.map((inv) => (
                <div key={inv.code} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-white tracking-wider">
                      {inv.code}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 mt-0.5 capitalize">
                      {inv.role} · {inv.status}
                      {inv.label ? ` · ${inv.label}` : ''} · Issued {formatTimestamp(inv.createdAt)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {inv.status === 'pending' && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleCopyCode(inv.code)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          {copiedCode === inv.code ? (
                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          {copiedCode === inv.code ? 'Copied' : 'Copy'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRevoke(inv.code)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900/60 hover:bg-red-50 dark:hover:bg-red-950/30"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Revoke
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
