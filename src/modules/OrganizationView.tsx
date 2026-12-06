import React, { useEffect, useState } from 'react';
import { Building2, Check, KeyRound, Plus } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { parseFriendlyError } from '../lib/firebase';
import {
  createOrganization,
  joinOrganizationWithCode,
  updateOrganization,
} from '../lib/orgService';
import { formatTimestamp } from '../types/models';

export function OrganizationView() {
  const {
    activeOrg,
    organizations,
    userProfile,
    currentRole,
    switchOrganization,
    refreshUserAndOrgs,
    pushToast,
  } = useApp();

  // Active org edit
  const [name, setName] = useState(activeOrg?.name ?? '');
  const [industry, setIndustry] = useState(activeOrg?.industry ?? '');
  const [description, setDescription] = useState(activeOrg?.description ?? '');
  const [savingEdit, setSavingEdit] = useState(false);

  // Create new org
  const [newName, setNewName] = useState('');
  const [newIndustry, setNewIndustry] = useState('Technology & Software');
  const [newDesc, setNewDesc] = useState('');
  const [creating, setCreating] = useState(false);

  // Join org
  const [joinCode, setJoinCode] = useState('');
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    setName(activeOrg?.name ?? '');
    setIndustry(activeOrg?.industry ?? '');
    setDescription(activeOrg?.description ?? '');
  }, [activeOrg?.id, activeOrg?.name, activeOrg?.industry, activeOrg?.description]);

  const handleUpdateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg || !userProfile) return;
    setSavingEdit(true);
    try {
      await updateOrganization(
        activeOrg.id,
        { name, industry, description },
        { uid: userProfile.uid, name: userProfile.displayName },
      );
      await refreshUserAndOrgs();
      pushToast('success', 'Organization settings saved.');
    } catch (err) {
      pushToast('error', parseFriendlyError(err));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile || newName.trim().length < 2) return;
    setCreating(true);
    try {
      await createOrganization({
        name: newName,
        industry: newIndustry,
        description: newDesc,
        user: userProfile,
      });
      setNewName('');
      setNewDesc('');
      await refreshUserAndOrgs();
      pushToast('success', `Organization "${newName.trim()}" created and activated.`);
    } catch (err) {
      pushToast('error', parseFriendlyError(err));
    } finally {
      setCreating(false);
    }
  };

  const handleJoinOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile || !joinCode.trim()) return;
    setJoining(true);
    try {
      await joinOrganizationWithCode({ code: joinCode, user: userProfile });
      setJoinCode('');
      await refreshUserAndOrgs();
      pushToast('success', 'Joined organization and switched workspace.');
    } catch (err) {
      pushToast('error', parseFriendlyError(err));
    } finally {
      setJoining(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
          Organization Management
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Switch tenants, edit active organization details, create a new workspace, or join via invite code.
        </p>
      </div>

      {/* Your Organizations */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-4">
          Your Organizations ({organizations.length})
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {organizations.map((org) => {
            const isCurrent = org.id === activeOrg?.id;
            return (
              <div
                key={org.id}
                className={`p-4 rounded-xl border transition-colors ${
                  isCurrent
                    ? 'border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/30'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">{org.name}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {org.industry} · Created {formatTimestamp(org.createdAt)}
                    </div>
                  </div>
                  {isCurrent && <Check className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />}
                </div>
                <div className="mt-4">
                  {isCurrent ? (
                    <span className="text-xs font-medium text-indigo-600 dark:text-indigo-400">Active workspace</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void switchOrganization(org.id)}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Switch to workspace
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Active Org Details */}
      {activeOrg && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Building2 className="w-4 h-4 text-slate-400" />
              Active Organization Profile
            </h2>
            <span className="text-xs font-mono text-slate-400">Tenant ID: {activeOrg.id}</span>
          </div>

          <form onSubmit={handleUpdateOrg} className="space-y-4 max-w-2xl">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Organization name
                </label>
                <input
                  type="text"
                  required
                  disabled={currentRole !== 'admin'}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Industry</label>
                <input
                  type="text"
                  disabled={currentRole !== 'admin'}
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Description</label>
              <textarea
                rows={3}
                disabled={currentRole !== 'admin'}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60"
              />
            </div>

            {currentRole === 'admin' ? (
              <button
                type="submit"
                disabled={savingEdit}
                className="px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg"
              >
                {savingEdit ? 'Saving...' : 'Save organization profile'}
              </button>
            ) : (
              <p className="text-xs text-slate-400">Only organization Admins can modify workspace profile settings.</p>
            )}
          </form>
        </div>
      )}

      {/* Create New Org & Join via Code */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleCreateOrg}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
        >
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Plus className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            Create New Organization
          </h2>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Name</label>
            <input
              type="text"
              required
              minLength={2}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Northstar Labs"
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Industry</label>
            <input
              type="text"
              value={newIndustry}
              onChange={(e) => setNewIndustry(e.target.value)}
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Description</label>
            <textarea
              rows={2}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Isolated tenant workspace..."
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <button
            type="submit"
            disabled={creating}
            className="px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg"
          >
            {creating ? 'Creating...' : 'Create organization'}
          </button>
        </form>

        <form
          onSubmit={handleJoinOrg}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 flex flex-col justify-between"
        >
          <div className="space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              Join Existing Organization
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Enter an invitation code issued by another organization’s Admin or Manager to gain tenant-isolated
              membership.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Invitation code
              </label>
              <input
                type="text"
                required
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="ECHO-XXXX-XXXX-XXXX"
                className="w-full px-3.5 py-2 text-sm font-mono tracking-wider rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>
          <div>
            <button
              type="submit"
              disabled={joining}
              className="px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg"
            >
              {joining ? 'Joining...' : 'Redeem invitation code'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
