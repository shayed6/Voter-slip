import { useState } from "react";
import { BookmarkPlus, Check, Save, Trash2 } from "lucide-react";
import type { SavedProfile } from "../types.ts";
import { enToBnDigits } from "../utils/voterUtils.ts";

interface ProfileSwitcherBarProps {
  profiles: SavedProfile[];
  activeProfileId: string | null;
  candidateName: string;
  centerName: string;
  onSelectProfile: (id: string) => void;
  onSaveNewProfile: (name: string) => void;
  onUpdateActiveProfile: () => void;
  onDeleteProfile: (id: string) => void;
}

export function ProfileSwitcherBar({
  profiles,
  activeProfileId,
  candidateName,
  centerName,
  onSelectProfile,
  onSaveNewProfile,
  onUpdateActiveProfile,
  onDeleteProfile,
}: ProfileSwitcherBarProps) {
  const [isAdding, setIsAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  const activeProfile = profiles.find((p) => p.id === activeProfileId) ?? null;

  const suggestedName = [candidateName, centerName]
    .map((x) => x.trim())
    .filter(
      (x) =>
        x &&
        x !== "প্রার্থীর নাম" &&
        x !== "কেন্দ্রের নাম"
    )
    .join(" — ");

  const handleOpenAdd = () => {
    setNewName(suggestedName || `প্রোফাইল ${enToBnDigits(profiles.length + 1)}`);
    setIsAdding(true);
    setConfirmDelete(false);
  };

  const handleConfirmAdd = () => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    onSaveNewProfile(trimmed);
    setNewName("");
    setIsAdding(false);
    setJustSaved(true);
    setTimeout(() => setJustSaved(false), 1600);
  };

  const handleUpdate = () => {
    onUpdateActiveProfile();
    setJustSaved(true);
    setTimeout(() => setJustSaved(false), 1600);
  };

  return (
    <div className="space-y-2.5 pb-4 border-b border-[#e8ede9]">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[#16201a]">
          সংরক্ষিত প্রোফাইল (প্রার্থী ও কেন্দ্র)
        </h3>
        <span className="text-[11px] text-[#526058] tabular-nums">
          {enToBnDigits(profiles.length)}টি
        </span>
      </div>

      {profiles.length > 0 ? (
        <select
          aria-label="সংরক্ষিত প্রোফাইল নির্বাচন"
          value={activeProfileId ?? ""}
          onChange={(e) => {
            setConfirmDelete(false);
            if (e.target.value) onSelectProfile(e.target.value);
          }}
          className="w-full px-2.5 py-2 rounded-lg border border-[#cfd8d2] text-xs bg-white text-[#16201a] focus:outline-none focus:border-[#0b6b3a]"
        >
          {!activeProfileId ? (
            <option value="">প্রোফাইল বেছে নিন...</option>
          ) : null}
          {profiles.map((profile) => (
            <option key={profile.id} value={profile.id}>
              {profile.name}
            </option>
          ))}
        </select>
      ) : (
        <p className="text-[11px] text-[#6b7670] leading-relaxed">
          প্রার্থীর নাম, ছবি, প্রতীক, কেন্দ্র ও ডিজাইন সেটিংস আলাদা নামে সংরক্ষণ করে পরে এক ক্লিকে বদলাতে পারবেন।
        </p>
      )}

      {isAdding ? (
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleConfirmAdd();
              if (e.key === "Escape") setIsAdding(false);
            }}
            placeholder="যেমন: ওয়ার্ড ৩ — সরকারি স্কুল"
            autoFocus
            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-[#0b6b3a] text-xs bg-white focus:outline-none"
          />
          <button
            type="button"
            onClick={handleConfirmAdd}
            disabled={!newName.trim()}
            className="px-2.5 py-1.5 rounded-lg bg-[#0b6b3a] text-white text-xs font-medium disabled:opacity-40 whitespace-nowrap"
          >
            সংরক্ষণ
          </button>
          <button
            type="button"
            onClick={() => setIsAdding(false)}
            className="px-2 py-1.5 rounded-lg border border-[#cfd8d2] text-xs text-[#526058] whitespace-nowrap"
          >
            বাতিল
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleOpenAdd}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#cfd8d2] bg-white text-xs font-medium text-[#16201a] hover:bg-[#f4f6f4] whitespace-nowrap"
          >
            <BookmarkPlus className="w-3.5 h-3.5 text-[#0b6b3a]" />
            নতুন সংরক্ষণ
          </button>

          {activeProfile ? (
            <>
              <button
                type="button"
                onClick={handleUpdate}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#0b6b3a] bg-[#eff7f2] text-xs font-medium text-[#0a4a28] hover:bg-[#e1f2e7] whitespace-nowrap"
              >
                {justSaved ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                {justSaved ? "সংরক্ষিত" : "আপডেট"}
              </button>

              {confirmDelete ? (
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteProfile(activeProfile.id);
                      setConfirmDelete(false);
                    }}
                    className="px-2 py-1.5 rounded-lg bg-[#b91c1c] text-white text-xs font-medium whitespace-nowrap"
                  >
                    মুছুন
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-2 py-1.5 rounded-lg border border-[#cfd8d2] text-xs text-[#526058] whitespace-nowrap"
                  >
                    না
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  title="প্রোফাইল মুছুন"
                  className="p-1.5 rounded-lg border border-[#cfd8d2] text-[#6b7670] hover:text-[#b91c1c] hover:border-[#fecaca]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
