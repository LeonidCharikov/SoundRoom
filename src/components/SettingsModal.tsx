import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Download,
  Loader2,
  RefreshCw,
  Settings2,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { getInitials, processAvatarFile } from '../lib/platformMeta';
import { updaterService, type UpdaterState } from '../services/updaterService';

interface SettingsModalProps {
  open: boolean;
  userName: string;
  userAvatar: string | null;
  updaterState: UpdaterState;
  p2pHostMode: boolean;
  serverBaseUrl: string;
  onClose: () => void;
  onChangeUserName: (name: string) => void;
  onChangeUserAvatar: (avatarDataUrl: string | null) => void;
  onOpenUpdatesModal: () => void;
}

export function SettingsModal({
  open,
  userName,
  userAvatar,
  updaterState,
  p2pHostMode,
  serverBaseUrl,
  onClose,
  onChangeUserName,
  onChangeUserAvatar,
  onOpenUpdatesModal,
}: SettingsModalProps) {
  const [draftName, setDraftName] = useState(userName);
  const [savedNotice, setSavedNotice] = useState(false);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraftName(userName);
    setSavedNotice(false);
    setPhotoError(null);
  }, [open, userName]);

  if (!open) return null;

  const trimmedDraft = draftName.trim();
  const hasNameChanged = trimmedDraft.length > 0 && trimmedDraft !== userName.trim();
  const isChecking = updaterState.status === 'checking';
  const hasUpdate =
    updaterState.status === 'available' || updaterState.status === 'downloading';

  const runtimeLabel = updaterState.isDesktop
    ? p2pHostMode
      ? 'Desktop App · Peer Hosted'
      : serverBaseUrl
        ? `Desktop App · ${serverBaseUrl.replace(/^https?:\/\//, '')}`
        : 'Desktop App'
    : 'Web App';

  const handleSaveName = (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmedDraft) return;
    onChangeUserName(trimmedDraft);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  };

  const handleAvatarSelected = async (file: File | undefined) => {
    if (!file) return;
    setPhotoError(null);
    setProcessingPhoto(true);
    try {
      const compactDataUrl = await processAvatarFile(file);
      onChangeUserAvatar(compactDataUrl);
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'Could not update profile photo.');
    } finally {
      setProcessingPhoto(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div className="w-full max-w-md bg-[#13151A] border border-white/[0.1] rounded-xl overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-white/[0.08]">
          <div className="flex items-center gap-2">
            <Settings2 className="w-4 h-4 text-[#F97316]" />
            <h2 id="settings-modal-title" className="text-sm font-semibold text-white">
              Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="w-8 h-8 inline-flex items-center justify-center rounded-md text-[#9CA3AF] hover:text-white hover:bg-white/[0.06] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Profile Picture */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-3.5">
              <div className="w-14 h-14 rounded-full overflow-hidden bg-[#F97316] text-[#0B0C0F] flex items-center justify-center text-base font-bold shrink-0 border border-white/[0.12]">
                {userAvatar ? (
                  <img
                    src={userAvatar}
                    alt={userName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  getInitials(userName)
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="text-xs font-medium text-[#D1D5DB]">Profile Picture</p>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    onChange={(e) => void handleAvatarSelected(e.target.files?.[0])}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={processingPhoto}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1A1D24] hover:bg-[#232732] border border-white/[0.08] rounded-md transition-colors disabled:opacity-50"
                  >
                    {processingPhoto ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Camera className="w-3.5 h-3.5 text-[#FB923C]" />
                    )}
                    <span>{userAvatar ? 'Change Photo' : 'Upload Photo'}</span>
                  </button>
                  {userAvatar && (
                    <button
                      type="button"
                      onClick={() => onChangeUserAvatar(null)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#9CA3AF] hover:text-[#F87171] hover:bg-white/[0.05] rounded-md transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove</span>
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-[#6B7280]">
                  Visible to everyone in your room’s People list and Chat.
                </p>
              </div>
            </div>
            {photoError && (
              <p role="alert" className="text-xs text-[#F87171]">
                {photoError}
              </p>
            )}
          </div>

          {/* Display Name */}
          <form onSubmit={handleSaveName} className="pt-4 border-t border-white/[0.08] space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-medium text-[#D1D5DB]">
              <User className="w-3.5 h-3.5 text-[#9CA3AF]" />
              <label htmlFor="settings-display-name">Display Name</label>
            </div>
            <div className="flex items-center gap-2">
              <input
                id="settings-display-name"
                type="text"
                value={draftName}
                maxLength={32}
                onChange={(e) => {
                  setDraftName(e.target.value);
                  if (savedNotice) setSavedNotice(false);
                }}
                placeholder="Enter your name"
                className="flex-1 min-w-0 px-3 py-2 text-sm text-white placeholder-[#6B7280] bg-[#0B0C10] border border-white/[0.1] rounded-lg focus:outline-none focus:border-[#F97316]"
              />
              <button
                type="submit"
                disabled={!hasNameChanged}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0B0C0F] bg-[#F97316] hover:bg-[#FB923C] rounded-lg transition-colors disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                {savedNotice ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Saved</span>
                  </>
                ) : (
                  <span>Save</span>
                )}
              </button>
            </div>
            <p className="text-[11px] text-[#6B7280]">
              Shown to other listeners in rooms, chat, and live broadcasts. Saved automatically on
              this device.
            </p>
          </form>

          {/* App Version & Updates */}
          <div className="pt-4 border-t border-white/[0.08] space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-[#D1D5DB]">App Version</p>
                <p className="text-[11px] text-[#6B7280] mt-0.5">{runtimeLabel}</p>
              </div>
              <span className="font-mono text-sm font-semibold text-white tabular-nums px-2.5 py-1 rounded-md bg-[#0B0C10] border border-white/[0.08]">
                v{updaterState.currentVersion}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[#0B0C10] border border-white/[0.07]">
              <div className="min-w-0 text-xs">
                {hasUpdate && updaterState.availableUpdate ? (
                  <p className="text-[#34D399] font-medium">
                    Update v{updaterState.availableUpdate.version} is ready
                  </p>
                ) : isChecking ? (
                  <p className="text-[#D1D5DB]">Checking for updates...</p>
                ) : updaterState.status === 'up-to-date' ? (
                  <p className="text-[#34D399]">You’re on the latest version</p>
                ) : updaterState.status === 'error' ? (
                  <p className="text-[#F87171] break-words">{updaterState.error || 'Update check failed'}</p>
                ) : (
                  <p className="text-[#9CA3AF]">
                    {updaterState.isDesktop
                      ? 'Automatic updates via GitHub Releases'
                      : 'Always latest version in browser'}
                  </p>
                )}
              </div>

              {hasUpdate ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenUpdatesModal();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#052E16] bg-[#34D399] hover:bg-[#6EE7B7] rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Install</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isChecking || !updaterState.isDesktop}
                  onClick={() => void updaterService.checkForUpdate(false)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1A1D24] hover:bg-[#232732] rounded-md transition-colors disabled:opacity-45 whitespace-nowrap shrink-0"
                >
                  {isChecking ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>Check</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-white bg-[#1A1D24] hover:bg-[#232732] rounded-lg transition-colors"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
