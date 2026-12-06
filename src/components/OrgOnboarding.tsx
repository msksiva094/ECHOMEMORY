import React, { useState } from 'react';
import { Building2, KeyRound, LogOut, Moon, Sun } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { createOrganization, joinOrganizationWithCode } from '../lib/orgService';
import { parseFriendlyError } from '../lib/firebase';

export function OrgOnboarding() {
  const { userProfile, refreshUserAndOrgs, logout, theme, toggleTheme, pushToast } = useApp();
  const [tab, setTab] = useState<'create' | 'join'>('create');
  const [orgName, setOrgName] = useState('');
  const [industry, setIndustry] = useState('Technology & Software');
  const [description, setDescription] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!userProfile) return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (orgName.trim().length < 2) {
      setError('Organization name must be at least 2 characters.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await createOrganization({
        name: orgName,
        industry,
        description,
        user: userProfile,
      });
      await refreshUserAndOrgs();
      pushToast('success', `Organization "${orgName.trim()}" created.`);
    } catch (err) {
      setError(parseFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteCode.trim()) {
      setError('Enter your invitation code.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await joinOrganizationWithCode({
        code: inviteCode,
        user: userProfile,
      });
      await refreshUserAndOrgs();
      pushToast('success', 'Successfully joined organization.');
    } catch (err) {
      setError(parseFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col">
      <header className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-indigo-600 flex items-center justify-center font-display font-bold text-white text-xs">
            EM
          </div>
          <span className="font-display font-semibold text-slate-900 dark:text-white">
            ECHOMEMORY
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-slate-500 dark:text-slate-400 hidden sm:inline">
            {userProfile.email}
          </span>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle theme"
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => logout()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8">
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white mb-2">
            Set up your organization
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mb-6">
            Every workspace in ECHOMEMORY is strictly tenant-isolated. Create a new organization or join an
            existing team with an invitation code.
          </p>

          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg mb-6">
            <button
              type="button"
              onClick={() => {
                setTab('create');
                setError('');
              }}
              className={`flex items-center justify-center gap-2 py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                tab === 'create'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              Create organization
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('join');
                setError('');
              }}
              className={`flex items-center justify-center gap-2 py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                tab === 'join'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              Join via invite code
            </button>
          </div>

          {error && (
            <div className="mb-5 p-3 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {tab === 'create' ? (
            <form onSubmit={handleCreate} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Organization name
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  placeholder="Acme Corp"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Industry
                </label>
                <select
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                >
                  <option>Technology &amp; Software</option>
                  <option>Financial Services</option>
                  <option>Healthcare &amp; Life Sciences</option>
                  <option>Manufacturing &amp; Industrial</option>
                  <option>Consulting &amp; Professional Services</option>
                  <option>Education &amp; Research</option>
                  <option>Government &amp; Public Sector</option>
                  <option>Other</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Workspace mission / description
                </label>
                <textarea
                  rows={3}
                  maxLength={1000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Central institutional memory for engineering architecture, product decisions, and operational policies."
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full px-4 py-2.5 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg transition-colors"
              >
                {busy ? 'Creating workspace...' : 'Create organization'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleJoin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Invitation code
                </label>
                <input
                  type="text"
                  required
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  placeholder="ECHO-XXXX-XXXX-XXXX"
                  className="w-full px-3.5 py-2.5 text-sm font-mono tracking-wider rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                />
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  Request an invitation code from your organization Admin or Manager in User Management.
                </p>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full px-4 py-2.5 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg transition-colors"
              >
                {busy ? 'Joining organization...' : 'Join organization'}
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
