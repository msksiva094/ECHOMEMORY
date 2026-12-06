import React, { useEffect, useMemo, useState } from 'react';
import { Edit3, FolderKanban, Plus, Trash2, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { parseFriendlyError } from '../lib/firebase';
import { createProject, deleteProject, updateProject } from '../lib/orgService';
import { formatTimestamp, type Project } from '../types/models';

const PROJECT_STATUSES: Project['status'][] = ['active', 'planning', 'on_hold', 'completed', 'archived'];

export function ProjectsView() {
  const {
    activeOrg,
    userProfile,
    currentRole,
    members,
    projects,
    memories,
    documents,
    decisions,
    focusedEntityId,
    clearFocusedEntity,
    navigateToEntity,
    pushToast,
  } = useApp();

  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<Project['status']>('active');
  const [leadId, setLeadId] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (focusedEntityId) {
      setSelectedId(focusedEntityId);
      clearFocusedEntity();
    }
  }, [focusedEntityId, clearFocusedEntity]);

  const filtered = useMemo(() => {
    if (statusFilter === 'all') return projects;
    return projects.filter((p) => p.status === statusFilter);
  }, [projects, statusFilter]);

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedId) ?? null,
    [projects, selectedId],
  );

  const openCreate = () => {
    setEditing(null);
    setName('');
    setCode('');
    setDescription('');
    setStatus('active');
    setLeadId(userProfile?.uid ?? '');
    setTagsInput('');
    setModalOpen(true);
  };

  const openEdit = (p: Project) => {
    setEditing(p);
    setName(p.name);
    setCode(p.code);
    setDescription(p.description);
    setStatus(p.status);
    setLeadId(p.leadId);
    setTagsInput(p.tags.join(', '));
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg || !userProfile) return;
    setSaving(true);
    try {
      const lead = members.find((m) => m.userId === leadId);
      const leadName = lead?.displayName ?? userProfile.displayName;
      const tags = tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      if (editing) {
        await updateProject({
          orgId: activeOrg.id,
          projectId: editing.id,
          name,
          code,
          description,
          status,
          leadId: leadId || userProfile.uid,
          leadName,
          tags,
          actor: { uid: userProfile.uid, name: userProfile.displayName },
        });
        pushToast('success', 'Project updated.');
      } else {
        const id = await createProject({
          orgId: activeOrg.id,
          name,
          code,
          description,
          status,
          leadId: leadId || userProfile.uid,
          leadName,
          tags,
          actor: { uid: userProfile.uid, name: userProfile.displayName },
        });
        setSelectedId(id);
        pushToast('success', 'Project created.');
      }
      setModalOpen(false);
    } catch (err) {
      pushToast('error', parseFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (p: Project) => {
    if (!activeOrg || !userProfile) return;
    try {
      await deleteProject(activeOrg.id, p.id, p.name, {
        uid: userProfile.uid,
        name: userProfile.displayName,
      });
      if (selectedId === p.id) setSelectedId(null);
      pushToast('success', 'Project deleted.');
    } catch (err) {
      pushToast('error', parseFriendlyError(err));
    }
  };

  const canModify = (p: Project) =>
    currentRole === 'admin' ||
    currentRole === 'manager' ||
    p.leadId === userProfile?.uid ||
    p.createdBy === userProfile?.uid;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">Projects</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Organize memories, documents, and decisions around active organizational initiatives.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          New project
        </button>
      </div>

      <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg w-fit overflow-x-auto">
        {['all', ...PROJECT_STATUSES].map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize whitespace-nowrap transition-colors ${
              statusFilter === st
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {st.replace('_', ' ')}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className={`${selectedProject ? 'xl:col-span-7' : 'xl:col-span-12'} grid grid-cols-1 md:grid-cols-2 gap-4`}>
          {filtered.length === 0 ? (
            <div className="md:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-12 text-center">
              <FolderKanban className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
                {projects.length === 0 ? 'No projects yet' : 'No matching projects'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-5">
                {projects.length === 0
                  ? 'Create a project to group related knowledge artifacts and visualize them in the Knowledge Graph.'
                  : 'Try switching the status filter or create a new project.'}
              </p>
              <button
                type="button"
                onClick={openCreate}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg"
              >
                <Plus className="w-3.5 h-3.5" />
                {projects.length === 0 ? 'Create first project' : 'New project'}
              </button>
            </div>
          ) : (
            filtered.map((p) => {
              const memCount = memories.filter((m) => m.projectId === p.id).length;
              const docCount = documents.filter((d) => d.projectId === p.id).length;
              const decCount = decisions.filter((d) => d.projectId === p.id).length;
              return (
                <div
                  key={p.id}
                  onClick={() => setSelectedId(p.id)}
                  className={`p-5 rounded-xl border cursor-pointer transition-colors ${
                    selectedId === p.id
                      ? 'bg-indigo-50/60 dark:bg-indigo-950/30 border-indigo-300 dark:border-indigo-800'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400 font-semibold">
                        {p.code}
                      </div>
                      <h3 className="text-base font-semibold text-slate-900 dark:text-white mt-0.5">{p.name}</h3>
                    </div>
                    {canModify(p) && (
                      <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => openEdit(p)}
                          className="p-1.5 rounded-md text-slate-400 hover:text-slate-900 dark:hover:text-white"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(p)}
                          className="p-1.5 rounded-md text-slate-400 hover:text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-2 line-clamp-2 leading-relaxed">
                    {p.description || 'No description provided.'}
                  </p>
                  <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="capitalize">
                      {p.status.replace('_', ' ')} · Lead: {p.leadName}
                    </span>
                    <span className="font-mono tabular-nums">
                      {memCount}m · {docCount}d · {decCount}dec
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Project Detail Drawer */}
        {selectedProject && (
          <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <div className="text-xs font-mono text-indigo-600 dark:text-indigo-400">{selectedProject.code}</div>
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  {selectedProject.name}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 capitalize">
                  {selectedProject.status.replace('_', ' ')} · Lead: {selectedProject.leadName} · Updated{' '}
                  {formatTimestamp(selectedProject.updatedAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="p-1.5 rounded-md text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              {selectedProject.description || 'No description recorded.'}
            </p>

            {/* Linked Knowledge */}
            <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                  Linked Memories ({memories.filter((m) => m.projectId === selectedProject.id).length})
                </h3>
                <div className="space-y-1.5">
                  {memories
                    .filter((m) => m.projectId === selectedProject.id)
                    .map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => navigateToEntity('memory', m.id)}
                        className="block w-full text-left text-xs text-indigo-600 dark:text-indigo-400 hover:underline truncate"
                      >
                        {m.title}
                      </button>
                    ))}
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                  Linked Documents ({documents.filter((d) => d.projectId === selectedProject.id).length})
                </h3>
                <div className="space-y-1.5">
                  {documents
                    .filter((d) => d.projectId === selectedProject.id)
                    .map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => navigateToEntity('documents', d.id)}
                        className="block w-full text-left text-xs text-indigo-600 dark:text-indigo-400 hover:underline truncate"
                      >
                        {d.title}
                      </button>
                    ))}
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                  Linked Decisions ({decisions.filter((d) => d.projectId === selectedProject.id).length})
                </h3>
                <div className="space-y-1.5">
                  {decisions
                    .filter((d) => d.projectId === selectedProject.id)
                    .map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => navigateToEntity('decisions', d.id)}
                        className="block w-full text-left text-xs text-indigo-600 dark:text-indigo-400 hover:underline truncate"
                      >
                        {d.title} ({d.status.replace('_', ' ')})
                      </button>
                    ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Project Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-lg p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800 mb-5">
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                {editing ? 'Edit Project' : 'Create Project'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-900 dark:hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Project name
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={140}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Zero-Trust Migration"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Code</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={24}
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    placeholder="SEC-01"
                    className="w-full px-3 py-2 text-sm font-mono uppercase rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as Project['status'])}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {PROJECT_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st.replace('_', ' ')}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Lead</label>
                  <select
                    value={leadId}
                    onChange={(e) => setLeadId(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {members.length > 0 ? (
                      members.map((m) => (
                        <option key={m.userId} value={m.userId}>
                          {m.displayName}
                        </option>
                      ))
                    ) : userProfile ? (
                      <option value={userProfile.uid}>{userProfile.displayName}</option>
                    ) : null}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Description</label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Scope, goals, and key milestones..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Tags</label>
                <input
                  type="text"
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                  placeholder="security, infrastructure, q4"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg"
                >
                  {saving ? 'Saving...' : editing ? 'Save changes' : 'Create project'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
