import React from 'react';
import {
  Award,
  BookOpen,
  ClipboardList,
  Compass,
  FileCode2,
  LogOut,
  Menu,
  User,
  Users,
  Video,
  X,
} from 'lucide-react';
import type { UserProfile, WorkspaceTab } from '../types/recruiting';

interface MercorSidebarProps {
  user: UserProfile;
  activeTab: WorkspaceTab;
  candidateCount: number;
  selectedForAssignmentCount: number;
  interviewReadyCount: number;
  offerReadyCount: number;
  exampleCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onOpenMobile: () => void;
  onSelectTab: (tab: WorkspaceTab) => void;
  onOpenExamples: () => void;
  onSignOut: () => void;
}

export const MercorSidebar: React.FC<MercorSidebarProps> = ({
  user,
  activeTab,
  candidateCount,
  selectedForAssignmentCount,
  interviewReadyCount,
  offerReadyCount,
  exampleCount,
  mobileOpen,
  onCloseMobile,
  onOpenMobile,
  onSelectTab,
  onOpenExamples,
  onSignOut,
}) => {
  const navItems: Array<{
    id: WorkspaceTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: 'qualities', label: 'Job & Criteria', icon: Compass },
    { id: 'candidates', label: 'Resumes', icon: Users, badge: candidateCount },
    {
      id: 'assignments',
      label: 'Assessments',
      icon: ClipboardList,
      badge: selectedForAssignmentCount,
    },
    { id: 'interview', label: 'Interviews', icon: Video, badge: interviewReadyCount },
    { id: 'scorecards', label: 'Final Hires', icon: Award, badge: offerReadyCount },
  ];

  const initials = user.fullName
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const handleNavClick = (tab: WorkspaceTab) => {
    onSelectTab(tab);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#FAFAFB] border-r border-zinc-200/90 select-none">
      {/* Brand Wordmark */}
      <div className="h-16 px-4 flex items-center justify-between border-b border-zinc-200/80 shrink-0">
        <button
          type="button"
          onClick={() => handleNavClick('qualities')}
          className="flex items-center gap-2.5 text-left cursor-pointer group"
        >
          <span className="w-8 h-8 rounded-lg bg-[#4F46E5] text-white flex items-center justify-center font-display font-bold text-sm tracking-tight shadow-xs group-hover:bg-[#4338CA] transition-colors">
            iD
          </span>
          <div>
            <div className="font-display font-bold text-[15px] tracking-tight text-zinc-950 leading-none">
              iDecide
            </div>
            <div className="text-[11px] text-zinc-500 mt-0.5 leading-none">AI Talent Platform</div>
          </div>
        </button>

        <button
          type="button"
          aria-label="Close navigation menu"
          onClick={onCloseMobile}
          className="lg:hidden p-1.5 text-zinc-500 hover:text-zinc-900 rounded-lg cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Primary Mercor-style Nav */}
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        <nav aria-label="Workspace navigation" className="space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => handleNavClick(item.id)}
                className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-[13.5px] font-medium transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-zinc-900 text-white shadow-xs'
                    : 'text-zinc-600 hover:bg-zinc-200/60 hover:text-zinc-950'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-zinc-500'}`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span
                    className={`text-[11px] font-mono font-semibold px-1.5 py-0.5 rounded-md tabular-nums ${
                      isActive
                        ? 'bg-white/15 text-white'
                        : 'bg-zinc-200/80 text-zinc-700'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Dedicated "Examples" Drawer Button */}
        <div className="pt-3 border-t border-zinc-200/80 space-y-2">
          <div className="px-3 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
            Sample Library
          </div>
          <button
            type="button"
            onClick={() => {
              onCloseMobile();
              onOpenExamples();
            }}
            className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-[13.5px] font-semibold bg-indigo-50/90 text-[#4F46E5] border border-indigo-200/80 hover:bg-indigo-100/80 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2.5">
              <BookOpen className="w-4 h-4 shrink-0" />
              <span>Examples</span>
            </span>
            <span className="text-[11px] font-mono bg-white text-[#4F46E5] border border-indigo-200/70 px-1.5 py-0.5 rounded-md tabular-nums">
              {exampleCount}
            </span>
          </button>
        </div>

        {/* Secondary Workspace Links */}
        <div className="pt-3 border-t border-zinc-200/80 space-y-1">
          <button
            type="button"
            aria-current={activeTab === 'profile' ? 'page' : undefined}
            onClick={() => handleNavClick('profile')}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] font-medium transition-colors cursor-pointer ${
              activeTab === 'profile'
                ? 'bg-zinc-200/80 text-zinc-950 font-semibold'
                : 'text-zinc-600 hover:bg-zinc-200/50 hover:text-zinc-950'
            }`}
          >
            <User className="w-4 h-4 text-zinc-500" />
            <span>Profile</span>
          </button>
          <button
            type="button"
            aria-current={activeTab === 'blueprint' ? 'page' : undefined}
            onClick={() => handleNavClick('blueprint')}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] font-medium transition-colors cursor-pointer ${
              activeTab === 'blueprint'
                ? 'bg-zinc-200/80 text-zinc-950 font-semibold'
                : 'text-zinc-600 hover:bg-zinc-200/50 hover:text-zinc-950'
            }`}
          >
            <FileCode2 className="w-4 h-4 text-zinc-500" />
            <span>How It Works</span>
          </button>
        </div>
      </div>

      {/* Bottom User Card + Sign Out */}
      <div className="p-3 border-t border-zinc-200/80 bg-[#FAFAFB] shrink-0">
        <div className="flex items-center gap-2.5 px-2 py-1.5">
          <div className="w-8 h-8 rounded-full bg-zinc-900 text-white text-xs font-semibold flex items-center justify-center shrink-0">
            {initials || 'ID'}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-semibold text-zinc-950 truncate">
              {user.fullName}
            </div>
            <div className="text-[11px] text-zinc-500 truncate">{user.email}</div>
          </div>
          <button
            type="button"
            aria-label="Sign out"
            title="Sign out"
            onClick={onSignOut}
            className="p-1.5 text-zinc-400 hover:text-zinc-900 hover:bg-zinc-200/70 rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Slim Sidebar */}
      <aside className="hidden lg:block w-[236px] shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Top Bar Trigger (rendered inside header flow on small screens) */}
      <div className="lg:hidden sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-xs border-b border-zinc-200 px-4 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            aria-label="Open navigation menu"
            onClick={onOpenMobile}
            className="p-2 -ml-1.5 text-zinc-700 hover:bg-zinc-100 rounded-lg cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>
          <span className="w-7 h-7 rounded-lg bg-[#4F46E5] text-white flex items-center justify-center font-display font-bold text-xs">
            iD
          </span>
          <span className="font-display font-bold text-[15px] text-zinc-950">iDecide</span>
        </div>

        <button
          type="button"
          onClick={onOpenExamples}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-50 text-[#4F46E5] border border-indigo-200/80 cursor-pointer"
        >
          <BookOpen className="w-3.5 h-3.5" />
          Examples
        </button>
      </div>

      {/* Mobile Slide-Over Sidebar */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-zinc-950/35 backdrop-blur-[1px]"
            onClick={onCloseMobile}
          />
          <div className="relative w-[264px] max-w-[82vw] h-full z-10 shadow-2xl">
            {sidebarContent}
          </div>
        </div>
      )}
    </>
  );
};
