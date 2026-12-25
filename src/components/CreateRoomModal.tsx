import { useState } from 'react';
import { Loader2, X } from 'lucide-react';

interface CreateRoomModalProps {
  open: boolean;
  defaultOwnerName: string;
  onClose: () => void;
  onCreated: (code: string, meta: { name: string; isPublic: boolean }) => void;
}

export function CreateRoomModal({
  open,
  defaultOwnerName,
  onClose,
  onCreated,
}: CreateRoomModalProps) {
  const [name, setName] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setCreating(true);
    try {
      const roomTitle = name.trim() || `${defaultOwnerName.trim() || 'Listener'}’s Studio`;
      const resp = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: roomTitle, isPublic }),
      });
      const data = (await resp.json()) as { code?: string; name?: string; error?: string };
      if (!resp.ok || !data.code) {
        setError(data.error || 'Could not create room.');
        return;
      }
      setName('');
      onCreated(data.code, { name: data.name || roomTitle, isPublic });
      onClose();
    } catch {
      setError('Network error while creating room.');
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

          <label className="inline-flex items-center gap-2 text-xs text-[#D1D5DB] cursor-pointer">
            <input
              type="checkbox"
              checked={isPublic}
              onChange={(e) => setIsPublic(e.target.checked)}
              className="rounded border-white/20 bg-[#0B0C10] accent-[#F97316]"
            />
            <span>Show in Rooms Directory</span>
          </label>

          {error && (
            <p role="alert" className="text-xs text-[#F87171]">
              {error}
            </p>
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
              <span>Create Room</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
