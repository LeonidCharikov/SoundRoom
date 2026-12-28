import { useState } from 'react';
import { Eye, EyeOff, Loader2, Lock, Radio, Server, ShieldCheck, X } from 'lucide-react';
import { apiUrl, getServerBaseUrl, isP2pHostMode } from '../lib/serverConfig';
import { generateP2pRoomCode } from '../services/p2pRoomTransport';

export interface CreatedRoomMeta {
  name: string;
  isPublic: boolean;
  p2pRole?: 'host' | 'join';
  passcode?: string | null;
  requireApproval?: boolean;
  hostToken?: string;
}

interface CreateRoomModalProps {
  open: boolean;
  defaultOwnerName: string;
  onClose: () => void;
  onCreated: (code: string, meta: CreatedRoomMeta) => void;
  onOpenServerModal: () => void;
}

export function CreateRoomModal({
  open,
  defaultOwnerName,
  onClose,
  onCreated,
  onOpenServerModal,
}: CreateRoomModalProps) {
  const [name, setName] = useState('');
  const [passcode, setPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [requireApproval, setRequireApproval] = useState(false);
  const [isPublic, setIsPublic] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showServerShortcut, setShowServerShortcut] = useState(false);

  if (!open) return null;

  const p2pMode = isP2pHostMode();

  const resetForm = () => {
    setName('');
    setPasscode('');
    setShowPasscode(false);
    setRequireApproval(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setShowServerShortcut(false);

    const roomTitle = name.trim() || `${defaultOwnerName.trim() || 'Listener'}’s Studio`;
    const cleanPasscode = passcode.trim().slice(0, 64) || null;

    // Peer-Hosted desktop mode: room creator hosts directly with zero server setup
    if (p2pMode) {
      const code = generateP2pRoomCode();
      resetForm();
      onCreated(code, {
        name: roomTitle,
        isPublic: false,
        p2pRole: 'host',
        passcode: cleanPasscode,
        requireApproval,
      });
      onClose();
      return;
    }

    setCreating(true);
    try {
      const resp = await fetch(apiUrl('/api/rooms'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: roomTitle,
          isPublic,
          passcode: cleanPasscode,
          requireApproval,
        }),
      });
      const data = (await resp.json()) as {
        code?: string;
        name?: string;
        hostToken?: string;
        error?: string;
      };
      if (!resp.ok || !data.code) {
        setError(data.error || 'Could not create room.');
        return;
      }
      resetForm();
      onCreated(data.code, {
        name: data.name || roomTitle,
        isPublic,
        passcode: cleanPasscode,
        requireApproval,
        hostToken: data.hostToken,
      });
      onClose();
    } catch {
      const target = getServerBaseUrl();
      setError(
        target
          ? `Cannot reach Soundroom server at ${target}. Check that the server is running or switch to Peer Hosting.`
          : 'Could not reach the Soundroom server.',
      );
      setShowServerShortcut(true);
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-room-title"
    >
      <div className="w-full max-w-md bg-[#14171F] border border-white/[0.1] rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/[0.08]">
          <h2 id="create-room-title" className="text-sm font-semibold text-white">
            New Listening Room
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="w-8 h-8 inline-flex items-center justify-center rounded-md text-[#9CA3AF] hover:text-white hover:bg-white/[0.06]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {p2pMode && (
            <div className="flex items-start gap-2.5 p-3 rounded-lg bg-[#0B0C10] border border-white/[0.08] text-xs text-[#D1D5DB]">
              <Radio className="w-4 h-4 text-[#34D399] shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                Hosted directly from your desktop app with an 8-character unguessable room code —
                add a passcode or host approval below for extra privacy.
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="modal-room-name" className="block text-xs text-[#9CA3AF]">
              Room name
            </label>
            <input
              id="modal-room-name"
              type="text"
              autoFocus
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Friday Night Audio Session"
              className="w-full px-3.5 py-2 text-sm text-white placeholder-[#6B7280] bg-[#0B0C10] border border-white/[0.1] rounded-lg focus:outline-none focus:border-[#F97316]"
            />
          </div>

          {/* Room Access Protection */}
          <div className="p-3.5 rounded-lg bg-[#0B0C10] border border-white/[0.08] space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-medium text-white">
              <ShieldCheck className="w-3.5 h-3.5 text-[#34D399]" />
              <span>Room Protection</span>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="modal-room-passcode" className="flex items-center gap-1.5 text-xs text-[#9CA3AF]">
                <Lock className="w-3 h-3" />
                <span>Room passcode (optional)</span>
              </label>
              <div className="relative">
                <input
                  id="modal-room-passcode"
                  type={showPasscode ? 'text' : 'password'}
                  maxLength={64}
                  autoComplete="new-password"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Leave blank for code-only access"
                  className="w-full pl-3 pr-9 py-2 text-xs text-white placeholder-[#6B7280] bg-[#14171F] border border-white/[0.1] rounded-md focus:outline-none focus:border-[#F97316]"
                />
                <button
                  type="button"
                  onClick={() => setShowPasscode((v) => !v)}
                  aria-label={showPasscode ? 'Hide passcode' : 'Show passcode'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#9CA3AF] hover:text-white"
                >
                  {showPasscode ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <label className="flex items-start gap-2 text-xs text-[#D1D5DB] cursor-pointer">
              <input
                type="checkbox"
                checked={requireApproval}
                onChange={(e) => setRequireApproval(e.target.checked)}
                className="mt-0.5 rounded border-white/20 bg-[#14171F] accent-[#F97316]"
              />
              <span className="leading-snug">
                Require host approval (Knock-to-Join) — guests wait in a private lobby until you
                let them in
              </span>
            </label>
          </div>

          {!p2pMode && (
            <label className="inline-flex items-center gap-2 text-xs text-[#D1D5DB] cursor-pointer">
              <input
                type="checkbox"
                checked={isPublic}
                onChange={(e) => setIsPublic(e.target.checked)}
                className="rounded border-white/20 bg-[#0B0C10] accent-[#F97316]"
              />
              <span>List in public Rooms Directory</span>
            </label>
          )}

          {error && (
            <div role="alert" className="space-y-2">
              <p className="text-xs text-[#F87171]">{error}</p>
              {showServerShortcut && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenServerModal();
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#FB923C] hover:text-white transition-colors"
                >
                  <Server className="w-3.5 h-3.5" />
                  <span>Open Hosting &amp; Relay Server Settings</span>
                </button>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-[#D1D5DB] hover:text-white bg-[#1D202A] rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#0B0C0F] bg-[#F97316] hover:bg-[#FB923C] rounded-lg transition-colors disabled:opacity-50"
            >
              {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{p2pMode ? 'Host Room' : 'Create Room'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
