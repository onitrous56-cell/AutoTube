import { useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, Loader2, UploadCloud, X } from 'lucide-react';
import { getCachedYouTubeToken, uploadBlobDirectlyToYouTube } from '../lib/firebaseAuth';
import type { CompiledVideoArtifact, PrivacyStatus, YouTubeChannelInfo } from '../types';

interface YouTubeUploadModalProps {
  open: boolean;
  onClose: () => void;
  artifact: CompiledVideoArtifact | null;
  channel: YouTubeChannelInfo | null;
  defaultPrivacy: PrivacyStatus;
  onRequireSignIn: () => Promise<void>;
  onUploadComplete: (
    artifactId: string,
    result: NonNullable<CompiledVideoArtifact['youtubeResult']>,
  ) => void;
}

export function YouTubeUploadModal({
  open,
  onClose,
  artifact,
  channel,
  defaultPrivacy,
  onRequireSignIn,
  onUploadComplete,
}: YouTubeUploadModalProps) {
  const [title, setTitle] = useState(artifact?.title || '');
  const [description, setDescription] = useState(artifact?.description || '');
  const [privacyStatus, setPrivacyStatus] = useState<PrivacyStatus>(defaultPrivacy);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [uploadedResult, setUploadedResult] = useState<
    CompiledVideoArtifact['youtubeResult'] | null
  >(artifact?.youtubeResult || null);

  useEffect(() => {
    if (open && artifact) {
      setTitle(artifact.title);
      setDescription(artifact.description);
      setPrivacyStatus(defaultPrivacy);
      setUploadedResult(artifact.youtubeResult || null);
      setError(null);
      setProgress(0);
    }
  }, [open, artifact, defaultPrivacy]);

  if (!open || !artifact) return null;

  async function handleConfirmUpload() {
    if (!artifact) return;
    setError(null);
    setUploading(true);
    setProgress(5);
    try {
      if (!channel || !getCachedYouTubeToken()) {
        await onRequireSignIn();
      }
      const res = await uploadBlobDirectlyToYouTube({
        blob: artifact.blob,
        title: title || artifact.title,
        description: description || artifact.description,
        tags: artifact.tags,
        privacyStatus,
        onProgress: (pct) => setProgress(pct),
      });
      setUploadedResult(res);
      onUploadComplete(artifact.id, res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'YouTube upload failed');
    } finally {
      setUploading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Confirm Direct YouTube Upload"
    >
      <div className="w-full max-w-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] rounded-lg overflow-hidden shadow-xl">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <UploadCloud className="w-4 h-4 text-blue-500" />
            <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
              Direct YouTube Upload Confirmation
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-900 dark:hover:text-white p-1"
            aria-label="Close Upload Modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-slate-500 dark:text-slate-400">Target YouTube Channel</div>
              <div className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5 truncate">
                {channel ? channel.title : 'Not connected yet (will prompt Google Sign-In)'}
              </div>
            </div>
            <div className="text-right font-mono text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
              {(artifact.sizeBytes / (1024 * 1024)).toFixed(2)} MB · {artifact.resolution}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block font-medium text-slate-700 dark:text-slate-300">
              YouTube Video Title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block font-medium text-slate-700 dark:text-slate-300">
              Description
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block font-medium text-slate-700 dark:text-slate-300">
              Visibility
            </label>
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-md">
              {(['private', 'unlisted', 'public'] as PrivacyStatus[]).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setPrivacyStatus(status)}
                  className={`py-1.5 px-2 text-xs font-medium rounded capitalize transition-colors ${
                    privacyStatus === status
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>

          {uploading && (
            <div className="space-y-1.5">
              <div className="flex justify-between font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                <span>Uploading resumable chunks to YouTube...</span>
                <span>{progress}%</span>
              </div>
              <div className="h-1.5 bg-slate-200 dark:bg-slate-800 rounded overflow-hidden">
                <div className="h-full bg-blue-500 transition-all" style={{ width: `${progress}%` }} />
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 rounded border border-rose-300 dark:border-rose-800/80 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-200">
              {error}
            </div>
          )}

          {uploadedResult && (
            <div className="p-3 rounded border border-emerald-300 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200 space-y-2">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>Uploaded to YouTube ({uploadedResult.privacyStatus})</span>
              </div>
              <div className="flex items-center gap-4">
                <a
                  href={uploadedResult.studioUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-300 hover:underline"
                >
                  <span>Open YouTube Studio</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
                <a
                  href={uploadedResult.watchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-200 hover:underline"
                >
                  <span>Watch Video</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-md"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirmUpload}
            disabled={uploading}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-md"
          >
            {uploading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{uploading ? 'Uploading...' : 'Confirm & Upload Video'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
