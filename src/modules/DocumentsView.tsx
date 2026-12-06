import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  FileText,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { uploadAndExtractDocument } from '../lib/api';
import { parseFriendlyError } from '../lib/firebase';
import {
  createDocumentRecord,
  deleteDocumentRecord,
  updateDocumentIndexing,
  updateDocumentMetadata,
} from '../lib/orgService';
import { formatTimestamp, type DocumentRecord } from '../types/models';

const DOC_CATEGORIES = [
  'Policy & Governance',
  'Architecture & RFC',
  'Product Spec',
  'Security & Compliance',
  'Operations & SOP',
  'Contract & Legal',
  'Financial Report',
  'Meeting Transcript',
  'General',
];

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DocumentsView() {
  const {
    activeOrg,
    userProfile,
    currentRole,
    documents,
    projects,
    focusedEntityId,
    clearFocusedEntity,
    selectedModel,
    pushToast,
  } = useApp();

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);

  // Upload state
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadCategory, setUploadCategory] = useState('Policy & Governance');
  const [uploadProjectId, setUploadProjectId] = useState('');
  const [uploadTags, setUploadTags] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [retryFileMap, setRetryFileMap] = useState<Record<string, File>>({});
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Metadata edit state
  const [editingDoc, setEditingDoc] = useState<DocumentRecord | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] = useState('General');
  const [editProjectId, setEditProjectId] = useState('');
  const [editTags, setEditTags] = useState('');

  useEffect(() => {
    if (focusedEntityId) {
      setSelectedDocId(focusedEntityId);
      clearFocusedEntity();
    }
  }, [focusedEntityId, clearFocusedEntity]);

  const selectedDoc = useMemo(
    () => documents.find((d) => d.id === selectedDocId) ?? null,
    [documents, selectedDocId],
  );

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return documents.filter((d) => {
      if (categoryFilter !== 'all' && d.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        d.fileName.toLowerCase().includes(q) ||
        d.summary.toLowerCase().includes(q) ||
        d.tags.some((t) => t.toLowerCase().includes(q)) ||
        d.extractedText.toLowerCase().includes(q)
      );
    });
  }, [documents, searchQuery, categoryFilter]);

  const handleFilePicked = (file: File | null) => {
    if (!file) return;
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (!['pdf', 'docx', 'txt', 'md'].includes(ext)) {
      pushToast('error', 'Unsupported file format. Please select a PDF, DOCX, or TXT file.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      pushToast('error', 'File exceeds the 10 MB size limit.');
      return;
    }
    setSelectedFile(file);
    if (!uploadTitle.trim()) {
      setUploadTitle(file.name.replace(/\.[^.]+$/, ''));
    }
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg || !userProfile || !selectedFile) return;

    const ext = selectedFile.name.split('.').pop()?.toLowerCase();
    const inferredType: 'pdf' | 'docx' | 'txt' =
      ext === 'pdf' ? 'pdf' : ext === 'docx' ? 'docx' : 'txt';
    const docTitle = uploadTitle.trim() || selectedFile.name.replace(/\.[^.]+$/, '');
    const tags = uploadTags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    setUploading(true);
    setProgress(10);

    let createdDocId = '';
    try {
      // 1. Create initial processing record in Firestore for transparent status tracking
      createdDocId = await createDocumentRecord({
        orgId: activeOrg.id,
        title: docTitle,
        fileName: selectedFile.name,
        fileType: inferredType,
        fileSize: selectedFile.size,
        category: uploadCategory,
        projectId: uploadProjectId,
        tags,
        status: 'processing',
        extractedText: '',
        summary: '',
        chunkCount: 0,
        wordCount: 0,
        errorMessage: '',
        embedding: [],
        actor: { uid: userProfile.uid, name: userProfile.displayName },
      });

      setRetryFileMap((prev) => ({ ...prev, [createdDocId]: selectedFile }));

      // 2. Upload & extract text + Gemini summary/embedding on Express backend
      const extracted = await uploadAndExtractDocument({
        file: selectedFile,
        title: docTitle,
        model: selectedModel,
        onProgress: (pct) => setProgress(pct),
      });

      // 3. Persist extracted content & vector into Firestore
      await updateDocumentIndexing({
        orgId: activeOrg.id,
        documentId: createdDocId,
        status: 'indexed',
        extractedText: extracted.extractedText,
        summary: extracted.summary,
        chunkCount: extracted.chunkCount,
        wordCount: extracted.wordCount,
        errorMessage: extracted.aiNotice ?? '',
        embedding: extracted.embedding,
      });

      setSelectedDocId(createdDocId);
      setSelectedFile(null);
      setUploadTitle('');
      setUploadTags('');
      if (fileInputRef.current) fileInputRef.current.value = '';

      if (extracted.aiNotice) {
        pushToast('info', `Document indexed (${extracted.wordCount} words). Note: ${extracted.aiNotice}`);
      } else {
        pushToast('success', `Document extracted & indexed (${extracted.wordCount.toLocaleString()} words).`);
      }
    } catch (err) {
      const msg = parseFriendlyError(err);
      if (createdDocId) {
        await updateDocumentIndexing({
          orgId: activeOrg.id,
          documentId: createdDocId,
          status: 'error',
          extractedText: '',
          summary: '',
          chunkCount: 0,
          wordCount: 0,
          errorMessage: msg.slice(0, 480),
          embedding: [],
        }).catch(() => {});
      }
      pushToast('error', msg);
    } finally {
      setUploading(false);
      setProgress(0);
    }
  };

  const handleRetryExtraction = async (docItem: DocumentRecord) => {
    if (!activeOrg) return;
    const cachedFile = retryFileMap[docItem.id];
    if (!cachedFile) {
      pushToast('error', 'Original file is no longer in browser memory. Please re-upload the document.');
      return;
    }

    setUploading(true);
    setProgress(15);
    try {
      await updateDocumentIndexing({
        orgId: activeOrg.id,
        documentId: docItem.id,
        status: 'processing',
        extractedText: '',
        summary: '',
        chunkCount: 0,
        wordCount: 0,
        errorMessage: '',
        embedding: [],
      });

      const extracted = await uploadAndExtractDocument({
        file: cachedFile,
        title: docItem.title,
        model: selectedModel,
        onProgress: (pct) => setProgress(pct),
      });

      await updateDocumentIndexing({
        orgId: activeOrg.id,
        documentId: docItem.id,
        status: 'indexed',
        extractedText: extracted.extractedText,
        summary: extracted.summary,
        chunkCount: extracted.chunkCount,
        wordCount: extracted.wordCount,
        errorMessage: extracted.aiNotice ?? '',
        embedding: extracted.embedding,
      });
      pushToast('success', 'Document recovered and indexed.');
    } catch (err) {
      const msg = parseFriendlyError(err);
      await updateDocumentIndexing({
        orgId: activeOrg.id,
        documentId: docItem.id,
        status: 'error',
        extractedText: '',
        summary: '',
        chunkCount: 0,
        wordCount: 0,
        errorMessage: msg.slice(0, 480),
        embedding: [],
      }).catch(() => {});
      pushToast('error', msg);
    } finally {
      setUploading(false);
      setProgress(0);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg || !editingDoc) return;
    try {
      await updateDocumentMetadata({
        orgId: activeOrg.id,
        documentId: editingDoc.id,
        title: editTitle,
        category: editCategory,
        projectId: editProjectId,
        tags: editTags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      });
      setEditingDoc(null);
      pushToast('success', 'Document metadata updated.');
    } catch (err) {
      pushToast('error', parseFriendlyError(err));
    }
  };

  const handleDelete = async (d: DocumentRecord) => {
    if (!activeOrg || !userProfile) return;
    try {
      await deleteDocumentRecord(activeOrg.id, d.id, d.title, {
        uid: userProfile.uid,
        name: userProfile.displayName,
      });
      if (selectedDocId === d.id) setSelectedDocId(null);
      pushToast('success', 'Document removed.');
    } catch (err) {
      pushToast('error', parseFriendlyError(err));
    }
  };

  const canDelete = (d: DocumentRecord) =>
    currentRole === 'admin' || currentRole === 'manager' || d.uploadedBy === userProfile?.uid;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
          Document Management
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Upload PDF, DOCX, and TXT files for server-side text extraction, semantic indexing, and AI citations.
        </p>
      </div>

      {/* Upload & Indexing Panel */}
      <form
        onSubmit={handleUpload}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              handleFilePicked(e.dataTransfer.files?.[0] ?? null);
            }}
            onClick={() => fileInputRef.current?.click()}
            className="lg:col-span-5 border border-dashed border-slate-300 dark:border-slate-700 hover:border-indigo-500 dark:hover:border-indigo-400 rounded-xl p-5 text-center cursor-pointer transition-colors bg-slate-50/70 dark:bg-slate-950/60"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.txt,.md"
              className="hidden"
              onChange={(e) => handleFilePicked(e.target.files?.[0] ?? null)}
            />
            <Upload className="w-5 h-5 text-indigo-600 dark:text-indigo-400 mx-auto mb-2" />
            {selectedFile ? (
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                  {selectedFile.name}
                </div>
                <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                  {formatFileSize(selectedFile.size)} · Ready to extract
                </div>
              </div>
            ) : (
              <div>
                <div className="text-xs font-medium text-slate-700 dark:text-slate-200">
                  Drop a PDF, DOCX, or TXT file here, or click to browse
                </div>
                <div className="text-[11px] text-slate-400 mt-1">Max 10 MB per document</div>
              </div>
            )}
          </div>

          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Document title
              </label>
              <input
                type="text"
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                placeholder="e.g., 2026 Security Architecture Policy"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Category
              </label>
              <select
                value={uploadCategory}
                onChange={(e) => setUploadCategory(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {DOC_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Linked project
              </label>
              <select
                value={uploadProjectId}
                onChange={(e) => setUploadProjectId(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="">Organization-wide</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Tags (comma-separated)
              </label>
              <input
                type="text"
                value={uploadTags}
                onChange={(e) => setUploadTags(e.target.value)}
                placeholder="soc2, compliance, rfc"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
          <div className="flex-1">
            {uploading && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                  <span>Extracting text, generating summary, and indexing vector...</span>
                  <span className="font-mono tabular-nums">{progress}%</span>
                </div>
                <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-indigo-600 transition-all duration-200"
                    style={{ width: `${progress}%` }}
                  />
                </div>
              </div>
            )}
          </div>
          <button
            type="submit"
            disabled={!selectedFile || uploading}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            {uploading ? 'Indexing document...' : 'Upload & index'}
          </button>
        </div>
      </form>

      {/* Search Bar */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search documents by title, filename, or extracted content..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300"
        >
          <option value="all">All categories</option>
          {DOC_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {/* Document Table & Preview Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className={`${selectedDoc ? 'xl:col-span-7' : 'xl:col-span-12'} bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden`}>
          {filteredDocs.length === 0 ? (
            <div className="p-12 text-center">
              <FileText className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
                {documents.length === 0 ? 'No documents uploaded yet' : 'No matching documents'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Upload PDF, DOCX, or TXT files above. Extracted content is indexed automatically so the AI Assistant
                can answer questions with accurate document references.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4">Document</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Words</th>
                    <th className="py-3 px-4">Uploaded</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {filteredDocs.map((d) => (
                    <tr
                      key={d.id}
                      onClick={() => setSelectedDocId(d.id)}
                      className={`cursor-pointer transition-colors ${
                        selectedDocId === d.id
                          ? 'bg-indigo-50/70 dark:bg-indigo-950/30'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{d.title}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {d.fileType.toUpperCase()} · {formatFileSize(d.fileSize)} · {d.category}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {d.status === 'indexed' && (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Indexed
                          </span>
                        )}
                        {d.status === 'processing' && (
                          <span className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 font-medium">
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            Processing
                          </span>
                        )}
                        {d.status === 'error' && (
                          <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-medium">
                            <AlertCircle className="w-3.5 h-3.5" />
                            Failed
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {d.wordCount.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-slate-500 dark:text-slate-400 whitespace-nowrap font-mono tabular-nums">
                        {formatTimestamp(d.createdAt)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1">
                          {d.status === 'error' && retryFileMap[d.id] && (
                            <button
                              type="button"
                              onClick={() => void handleRetryExtraction(d)}
                              title="Retry extraction"
                              className="p-1.5 rounded-md text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setSelectedDocId(d.id)}
                            title="Preview document"
                            className="p-1.5 rounded-md text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          {canDelete(d) && (
                            <button
                              type="button"
                              onClick={() => void handleDelete(d)}
                              title="Delete document"
                              className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Document Preview Drawer */}
        {selectedDoc && (
          <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  {selectedDoc.title}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {selectedDoc.fileName} · {selectedDoc.wordCount.toLocaleString()} words · {selectedDoc.chunkCount}{' '}
                  chunks · By {selectedDoc.uploadedByName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDocId(null)}
                className="p-1.5 rounded-md text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {selectedDoc.errorMessage && (
              <div className="p-3 rounded-lg border border-amber-200 dark:border-amber-900/70 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-200">
                {selectedDoc.errorMessage}
              </div>
            )}

            {selectedDoc.summary && (
              <div>
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                  AI executive summary
                </h3>
                <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                  {selectedDoc.summary}
                </p>
              </div>
            )}

            <div>
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                Extracted text preview
              </h3>
              <div className="text-xs font-mono text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-4 max-h-96 overflow-y-auto">
                {selectedDoc.extractedText || 'No text available.'}
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setEditingDoc(selectedDoc);
                  setEditTitle(selectedDoc.title);
                  setEditCategory(selectedDoc.category);
                  setEditProjectId(selectedDoc.projectId);
                  setEditTags(selectedDoc.tags.join(', '));
                }}
                className="flex-1 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-800 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Edit metadata
              </button>
              {selectedDoc.status === 'error' && retryFileMap[selectedDoc.id] && (
                <button
                  type="button"
                  onClick={() => void handleRetryExtraction(selectedDoc)}
                  className="px-3 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg"
                >
                  Retry extraction
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Edit Metadata Modal */}
      {editingDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-6">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white mb-4">
              Update Document Metadata
            </h2>
            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Title</label>
                <input
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Category</label>
                <select
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {DOC_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Project</label>
                <select
                  value={editProjectId}
                  onChange={(e) => setEditProjectId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">Organization-wide</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Tags</label>
                <input
                  type="text"
                  value={editTags}
                  onChange={(e) => setEditTags(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setEditingDoc(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg"
                >
                  Save changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
