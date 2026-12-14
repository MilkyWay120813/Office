import React, { useState } from 'react';
import { CheckCircle2, LogOut, ShieldCheck } from 'lucide-react';
import type { UserProfile, UserRole } from '../types/recruiting';

interface ProfileViewProps {
  user: UserProfile;
  authToken: string;
  onProfileUpdated: (updated: UserProfile) => void;
  onSignOut: () => void;
  onOpenBlueprint: () => void;
}

const ROLE_OPTIONS: Array<{ value: UserRole; label: string; desc: string }> = [
  {
    value: 'recruiter',
    label: 'Recruiter',
    desc: 'Manage qualities, candidate ratings, assignments & HITL approvals',
  },
  {
    value: 'hiring_manager',
    label: 'Hiring Manager',
    desc: 'Review shortlists, watch interview highlights & calibrate decisions',
  },
  {
    value: 'org_admin',
    label: 'Org Admin',
    desc: 'Configure compliance policies, ATS sync & data deletion controls',
  },
];

export const ProfileView: React.FC<ProfileViewProps> = ({
  user,
  authToken,
  onProfileUpdated,
  onSignOut,
  onOpenBlueprint,
}) => {
  const [fullName, setFullName] = useState(user.fullName);
  const [title, setTitle] = useState(user.title);
  const [organization, setOrganization] = useState(user.organization);
  const [timezone, setTimezone] = useState(user.timezone);
  const [role, setRole] = useState<UserRole>(user.role);
  const [bio, setBio] = useState(user.bio);

  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const initials = fullName
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedNotice(false);
    if (!fullName.trim()) {
      setError('Full name is required.');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/auth/profile', {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
          'X-Requested-With': 'iDecide-Client',
        },
        body: JSON.stringify({ fullName, title, organization, timezone, role, bio }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update profile.');
      onProfileUpdated(data.user);
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save changes.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-7">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-zinc-900 text-white flex items-center justify-center font-display text-lg font-bold">
            {initials || 'ID'}
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold text-zinc-950">{user.fullName}</h1>
            <p className="text-sm text-zinc-500 mt-0.5">
              {user.email} · Member since {user.createdAt}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onSignOut}
          className="inline-flex items-center gap-2 px-4 h-10 text-sm font-medium text-zinc-700 bg-white border border-zinc-200 hover:bg-zinc-50 rounded-xl cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          Sign Out
        </button>
      </div>

      {/* Profile Settings Form */}
      <form
        onSubmit={handleSave}
        className="bg-white border border-zinc-200 rounded-2xl p-6 sm:p-7 space-y-6"
      >
        <div className="border-b border-zinc-100 pb-4">
          <h2 className="text-base font-semibold text-zinc-950">iDecide Account & Role Settings</h2>
          <p className="text-xs text-zinc-500 mt-1">
            Your account and workspace state persist across refreshes and restarts.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="prof-name" className="block text-xs font-semibold text-zinc-700 mb-1.5">
              Full Name
            </label>
            <input
              id="prof-name"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full h-10 rounded-xl border border-zinc-200 px-3.5 text-sm text-zinc-900 focus:border-[#4F46E5] focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="prof-title" className="block text-xs font-semibold text-zinc-700 mb-1.5">
              Job Title
            </label>
            <input
              id="prof-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full h-10 rounded-xl border border-zinc-200 px-3.5 text-sm text-zinc-900 focus:border-[#4F46E5] focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="prof-org" className="block text-xs font-semibold text-zinc-700 mb-1.5">
              Organization
            </label>
            <input
              id="prof-org"
              type="text"
              value={organization}
              onChange={(e) => setOrganization(e.target.value)}
              className="w-full h-10 rounded-xl border border-zinc-200 px-3.5 text-sm text-zinc-900 focus:border-[#4F46E5] focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="prof-tz" className="block text-xs font-semibold text-zinc-700 mb-1.5">
              Timezone
            </label>
            <input
              id="prof-tz"
              type="text"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="w-full h-10 rounded-xl border border-zinc-200 px-3.5 text-sm text-zinc-900 focus:border-[#4F46E5] focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label htmlFor="prof-role" className="block text-xs font-semibold text-zinc-700 mb-1.5">
            Workspace Role (RBAC)
          </label>
          <select
            id="prof-role"
            value={role}
            onChange={(e) => setRole(e.target.value as UserRole)}
            className="w-full h-10 rounded-xl border border-zinc-200 bg-white px-3.5 text-sm text-zinc-900 focus:border-[#4F46E5] focus:outline-none"
          >
            {ROLE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label} — {opt.desc}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="prof-bio" className="block text-xs font-semibold text-zinc-700 mb-1.5">
            Profile Summary
          </label>
          <textarea
            id="prof-bio"
            rows={3}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="Brief note about your hiring focus or candidate background..."
            className="w-full rounded-xl border border-zinc-200 px-3.5 py-2.5 text-sm text-zinc-900 focus:border-[#4F46E5] focus:outline-none"
          />
        </div>

        {error && (
          <p role="alert" className="text-sm font-medium text-red-700">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-zinc-100">
          <div>
            {savedNotice ? (
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700">
                <CheckCircle2 className="w-4 h-4" />
                Profile saved
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500">
                <ShieldCheck className="w-4 h-4 text-zinc-400" />
                Protected with HttpOnly session cookie & salted password hash
              </span>
            )}
          </div>
          <button
            type="submit"
            disabled={saving}
            className="px-5 h-10 text-sm font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl disabled:opacity-50 cursor-pointer"
          >
            {saving ? 'Saving…' : 'Save Profile'}
          </button>
        </div>
      </form>

      {/* Architecture Reference Card */}
      <div className="bg-white border border-zinc-200 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-zinc-950">Engineering & System Blueprint</h3>
          <p className="text-xs text-zinc-500 mt-0.5">
            Inspect the PostgreSQL + pgvector DDL, architecture diagram, AI JSON schemas, and API specs.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenBlueprint}
          className="px-4 h-9 text-xs font-semibold text-zinc-800 bg-zinc-100 hover:bg-zinc-200 rounded-xl whitespace-nowrap cursor-pointer"
        >
          Open Blueprint
        </button>
      </div>
    </div>
  );
};
