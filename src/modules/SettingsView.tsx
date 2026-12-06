import React, { useEffect, useState } from 'react';
import { sendPasswordResetEmail } from 'firebase/auth';
import { KeyRound, Moon, ShieldCheck, Sun } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { auth, parseFriendlyError } from '../lib/firebase';
import { updateOwnOrgMemberProfile, updateUserProfile } from '../lib/orgService';
import type { SupportedModelId } from '../types/models';

export function SettingsView() {
  const {
    activeOrg,
    userProfile,
    currentMember,
    theme,
    setTheme,
    selectedModel,
    setSelectedModel,
    refreshUserAndOrgs,
    pushToast,
  } = useApp();

  const [displayName, setDisplayName] = useState(userProfile?.displayName ?? '');
  const [jobTitle, setJobTitle] = useState(currentMember?.jobTitle ?? userProfile?.jobTitle ?? '');
  const [department, setDepartment] = useState(currentMember?.department ?? userProfile?.department ?? '');
  const [saving, setSaving] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);

  useEffect(() => {
    setDisplayName(userProfile?.displayName ?? '');
    setJobTitle(currentMember?.jobTitle ?? userProfile?.jobTitle ?? '');
    setDepartment(currentMember?.department ?? userProfile?.department ?? '');
  }, [userProfile, currentMember]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile) return;
    setSaving(true);
    try {
      await updateUserProfile(userProfile.uid, { displayName, jobTitle, department });
      if (activeOrg) {
        await updateOwnOrgMemberProfile({
          orgId: activeOrg.id,
          userId: userProfile.uid,
          displayName,
          jobTitle,
          department,
        });
      }
      await refreshUserAndOrgs();
      pushToast('success', 'Profile updated.');
    } catch (err) {
      pushToast('error', parseFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSendPasswordReset = async () => {
    if (!userProfile?.email) return;
    setResetBusy(true);
    try {
      await sendPasswordResetEmail(auth, userProfile.email);
      pushToast('success', `Password reset link sent to ${userProfile.email}.`);
    } catch (err) {
      pushToast('error', parseFriendlyError(err));
    } finally {
      setResetBusy(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">Settings</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Configure your profile, theme appearance, and default Gemini model preferences.
        </p>
      </div>

      {/* Profile */}
      <form
        onSubmit={handleSaveProfile}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
      >
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">User Profile</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Full name</label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Verified email (read-only)
            </label>
            <input
              type="email"
              disabled
              value={userProfile?.email ?? ''}
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Job title</label>
            <input
              type="text"
              value={jobTitle}
              onChange={(e) => setJobTitle(e.target.value)}
              placeholder="Principal Architect"
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Department</label>
            <input
              type="text"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              placeholder="Platform Engineering"
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg"
        >
          {saving ? 'Saving profile...' : 'Save profile'}
        </button>
      </form>

      {/* Appearance & AI Model */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-1">Appearance</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
            Choose between crisp enterprise light mode and high-legibility dark mode.
          </p>
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg">
            <button
              type="button"
              onClick={() => setTheme('light')}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md transition-colors ${
                theme === 'light'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              Light theme
            </button>
            <button
              type="button"
              onClick={() => setTheme('dark')}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md transition-colors ${
                theme === 'dark'
                  ? 'bg-slate-800 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              Dark theme
            </button>
          </div>
        </div>

        <div className="pt-5 border-t border-slate-200 dark:border-slate-800">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-1">
            Default Gemini AI Model
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
            All AI calls are routed securely server-side with rate-limiting, deduplication, and exponential backoff.
          </p>
          <select
            value={selectedModel}
            onChange={(e) => setSelectedModel(e.target.value as SupportedModelId)}
            className="w-full sm:w-80 px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          >
            <option value="gemini-4-hydrogen">Gemini 4 Flash — Balanced reasoning (Default)</option>
            <option value="gemini-3.1-flash-lite">Gemini 3.1 Flash Lite — Ultra-low latency</option>
          </select>
        </div>
      </div>

      {/* Security & Account Recovery */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          Account Security
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          Your session is verified by Firebase Authentication and validated server-side via Firebase Admin SDK on every
          API call. Organization records are isolated by Cloud Firestore security rules.
        </p>
        <button
          type="button"
          disabled={resetBusy}
          onClick={() => void handleSendPasswordReset()}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <KeyRound className="w-3.5 h-3.5" />
          {resetBusy ? 'Sending reset link...' : 'Send password reset email'}
        </button>
      </div>
    </div>
  );
}
