import React, { useState, useEffect, useRef, Suspense } from 'react';
import {
  ShieldCheck,
  BookOpen,
  Trophy,
  LogOut,
  LogIn,
  ChevronDown,
  User,
  LayoutDashboard,
  Lock,
  Menu,
  X,
  Info,
  MessageSquare,
  Library,
  Briefcase,
  Wrench,
  Search,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { EvalniumLogo } from './brand/EvalniumLogo';
import { NotificationBell } from './NotificationBell';
import { ThemeToggle } from './ThemeToggle';
import { lazyWithRetry } from '../utils/lazyWithRetry';

const AuthModal = lazyWithRetry(() => import('./auth/AuthModal').then((m) => ({ default: m.AuthModal })));
const EditProfileModal = lazyWithRetry(() => import('./auth/EditProfileModal').then((m) => ({ default: m.EditProfileModal })));
const AboutModal = lazyWithRetry(() => import('./common/AboutModal').then((m) => ({ default: m.AboutModal })));

interface NavbarProps {
  activeTab: 'user' | 'pyq' | 'dashboard' | 'leaderboard' | 'doubts' | 'resources' | 'jobs' | 'tools' | 'about' | 'saved' | 'terms' | 'privacy' | 'admin';
  setActiveTab: (tab: 'user' | 'pyq' | 'dashboard' | 'leaderboard' | 'doubts' | 'resources' | 'jobs' | 'tools' | 'about' | 'saved' | 'terms' | 'privacy' | 'admin') => void;
  isAdminAuthenticated: boolean;
  onAdminLogout: () => void;
  onCandidateLogout?: () => void;
  totalQuizzesCount: number;
  onOpenRevisionHub?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  isAdminAuthenticated,
  onAdminLogout,
  onCandidateLogout,
  totalQuizzesCount,
  onOpenRevisionHub,
}) => {
  const { currentUser, logoutCandidate } = useAuth();
  const [showAuthModal, setShowAuthModal] = useState<boolean>(false);
  const [showEditProfileModal, setShowEditProfileModal] = useState<boolean>(false);
  const [showAboutModal, setShowAboutModal] = useState<boolean>(false);
  const [showUserDropdown, setShowUserDropdown] = useState<boolean>(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);

  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close user dropdown on outside click or Escape key
  useEffect(() => {
    if (!showUserDropdown) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setShowUserDropdown(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowUserDropdown(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [showUserDropdown]);

  // Body scroll lock, Escape close, and viewport resize auto-close for slide-over drawer
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    const handleResize = () => {
      if (window.innerWidth >= 1024) setMobileMenuOpen(false);
    };

    document.addEventListener('keydown', handleEsc);
    window.addEventListener('resize', handleResize);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', handleEsc);
      window.removeEventListener('resize', handleResize);
    };
  }, [mobileMenuOpen]);

  const isAdminVisible =
    isAdminAuthenticated &&
    (!currentUser || currentUser.role === 'admin');

  const navigateTo = (tab: 'user' | 'dashboard' | 'leaderboard' | 'doubts' | 'resources' | 'jobs' | 'tools' | 'about' | 'saved' | 'admin') => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  const handleSignOutAll = () => {
    setShowUserDropdown(false);
    setMobileMenuOpen(false);
    onAdminLogout();
    logoutCandidate();
    onCandidateLogout?.();
  };

  return (
    <>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[100] focus:px-3 focus:py-2 focus:rounded-lg focus:bg-slate-900 focus:text-white focus:text-xs focus:font-semibold"
      >
        Skip to main content
      </a>
      <header className="sticky top-0 z-40 bg-white border-b border-slate-200/90 text-slate-900">
        <div className="max-w-7xl mx-auto px-2.5 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-3">
          {/* Left: Brand + Desktop Navigation Links */}
          <div className="flex items-center gap-3 xl:gap-6 min-w-0">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                navigateTo('user');
              }}
              className="text-left focus:outline-none cursor-pointer shrink-0"
              aria-label="Go to Evalnium home"
            >
              <span className="sm:hidden">
                <EvalniumLogo size="sm" showSubtext={false} />
              </span>
              <span className="hidden sm:inline-flex">
                <EvalniumLogo size="sm" showSubtext={true} />
              </span>
            </a>

            {/* Desktop Primary Navigation (1024px+ — 100% Unified Evalnium Blue active grammar) */}
            <nav className="hidden lg:flex items-center gap-0.5 xl:gap-1 min-w-0 overflow-x-auto no-scrollbar" aria-label="Main navigation">
              <a
                href="/exams"
                onClick={(e) => {
                  e.preventDefault();
                  navigateTo('user');
                }}
                className={`px-2.5 xl:px-3 py-1.5 xl:py-2 rounded-lg text-[13px] font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${activeTab === 'user'
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
                  }`}
              >
                <BookOpen className={`w-4 h-4 ${activeTab === 'user' ? 'text-blue-700' : 'text-slate-400'}`} />
                <span>Exams</span>
                <span className={`ml-0.5 text-[11px] font-mono font-semibold px-1.5 py-0.2 rounded-md ${activeTab === 'user' ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-slate-500'}`}>
                  {totalQuizzesCount}
                </span>
              </a>

              {currentUser && (
                <button
                  type="button"
                  onClick={() => navigateTo('dashboard')}
                  className={`px-2.5 xl:px-3 py-1.5 xl:py-2 rounded-lg text-[13px] font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${activeTab === 'dashboard'
                      ? 'bg-blue-50 text-blue-700'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
                    }`}
                >
                  <LayoutDashboard className={`w-4 h-4 ${activeTab === 'dashboard' ? 'text-blue-700' : 'text-slate-400'}`} />
                  <span>Dashboard</span>
                </button>
              )}

              <a
                href="/rankings"
                onClick={(e) => {
                  e.preventDefault();
                  navigateTo('leaderboard');
                }}
                className={`px-2.5 xl:px-3 py-1.5 xl:py-2 rounded-lg text-[13px] font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${activeTab === 'leaderboard'
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
                  }`}
              >
                <Trophy className={`w-4 h-4 ${activeTab === 'leaderboard' ? 'text-blue-700' : 'text-slate-400'}`} />
                <span>Rankings</span>
                {!currentUser && !isAdminAuthenticated && (
                  <Lock className="w-3 h-3 text-slate-400 shrink-0" />
                )}
              </a>

              <a
                href="/doubts"
                onClick={(e) => {
                  e.preventDefault();
                  navigateTo('doubts');
                }}
                className={`px-2.5 xl:px-3 py-1.5 xl:py-2 rounded-lg text-[13px] font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${activeTab === 'doubts'
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
                  }`}
                title="Student Questions & Doubts Discussion Hub"
              >
                <MessageSquare className={`w-4 h-4 ${activeTab === 'doubts' ? 'text-blue-700' : 'text-slate-400'}`} />
                <span>Doubts</span>
              </a>

              <a
                href="/resources"
                onClick={(e) => {
                  e.preventDefault();
                  navigateTo('resources');
                }}
                className={`px-2.5 xl:px-3 py-1.5 xl:py-2 rounded-lg text-[13px] font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${activeTab === 'resources'
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
                  }`}
                title="LIS Books, UGC NET Syllabus & Study Guides"
              >
                <Library className={`w-4 h-4 ${activeTab === 'resources' ? 'text-blue-700' : 'text-slate-400'}`} />
                <span>Resources</span>
              </a>

              <a
                href="/jobs"
                onClick={(e) => {
                  e.preventDefault();
                  navigateTo('jobs');
                }}
                className={`px-2.5 xl:px-3 py-1.5 xl:py-2 rounded-lg text-[13px] font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${activeTab === 'jobs'
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
                  }`}
                title="LIS Jobs, Traineeships, Notifications & Conferences"
              >
                <Briefcase className={`w-4 h-4 ${activeTab === 'jobs' ? 'text-blue-700' : 'text-slate-400'}`} />
                <span>Jobs</span>
              </a>

              <a
                href="/tools"
                onClick={(e) => {
                  e.preventDefault();
                  navigateTo('tools');
                }}
                className={`px-2.5 xl:px-3 py-1.5 xl:py-2 rounded-lg text-[13px] font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${activeTab === 'tools'
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
                  }`}
                title="LIS Experience Calculator, Chrono Atlas & MARC 21 / DDC 23 Finder"
              >
                <Wrench className={`w-4 h-4 ${activeTab === 'tools' ? 'text-blue-700' : 'text-slate-400'}`} />
                <span>Tools</span>
              </a>

              <a
                href="/about"
                onClick={(e) => {
                  e.preventDefault();
                  navigateTo('about');
                }}
                className={`px-2.5 xl:px-3 py-1.5 xl:py-2 rounded-lg text-[13px] font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${activeTab === 'about'
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
                  }`}
                title="About Evalnium Portal & Features"
              >
                <Info className={`w-4 h-4 ${activeTab === 'about' ? 'text-blue-700' : 'text-slate-400'}`} />
                <span>About</span>
              </a>

              {isAdminVisible && (
                <a
                  href="#/admin"
                  onClick={(e) => {
                    e.preventDefault();
                    navigateTo('admin');
                  }}
                  title="Admin Studio"
                  className={`px-2 xl:px-2.5 py-1.5 rounded-lg text-xs xl:text-[13px] font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${activeTab === 'admin'
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200/80'
                      : 'text-emerald-700 hover:bg-emerald-50/70'
                    }`}
                >
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Admin</span>
                </a>
              )}
            </nav>
          </div>

          {/* Right: Borderless Calm Utility Controls (X.com / LinkedIn style) */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {/* Desktop Exit Admin shortcut when logged in purely as Admin */}
            {!currentUser && isAdminAuthenticated && (
              <button
                type="button"
                onClick={onAdminLogout}
                className="hidden sm:flex items-center justify-center p-2 rounded-full text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer shrink-0"
                title="Exit Admin Studio"
                aria-label="Exit Admin Studio"
              >
                <LogOut className="w-[18px] h-[18px] shrink-0" />
              </button>
            )}

            {/* Quick-Jump Search Palette Trigger (Ctrl+K) */}
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('evalnium:open-quick-search'))}
              className="p-2 rounded-full text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer inline-flex items-center justify-center shrink-0"
              title="Quick Search (Ctrl+K)"
              aria-label="Open Quick Search"
            >
              <Search className="w-[18px] h-[18px]" />
            </button>

            {/* Eye-Comfort Reading Mode Toggle (Desktop navbar; on mobile lives cleanly inside menu drawer) */}
            <div className="hidden sm:inline-flex">
              <ThemeToggle />
            </div>

            {/* In-App Notification Bell (Strictly for Logged-In Users) */}
            {currentUser && <NotificationBell onNavigateTab={setActiveTab} />}

            {/* Account Dropdown or Sign In CTA */}
            {currentUser ? (
              <div className="relative" ref={dropdownRef}>
                <button
                  type="button"
                  onClick={() => setShowUserDropdown((prev) => !prev)}
                  className="flex items-center gap-1.5 p-1 sm:pr-2 rounded-full hover:bg-slate-100 transition-colors cursor-pointer"
                  aria-expanded={showUserDropdown}
                  aria-haspopup="menu"
                >
                  {currentUser.avatarUrl ? (
                    <img
                      src={currentUser.avatarUrl}
                      alt={currentUser.name}
                      width={28}
                      height={28}
                      className="w-7 h-7 rounded-full object-cover border border-slate-200 shrink-0"
                    />
                  ) : (
                    <div className="w-7 h-7 rounded-full bg-blue-700 text-white font-bold text-xs flex items-center justify-center shrink-0">
                      {currentUser.name ? currentUser.name.charAt(0).toUpperCase() : 'U'}
                    </div>
                  )}
                  <div className="hidden sm:block text-left max-w-[120px]">
                    <p className="text-[13px] font-semibold text-slate-900 truncate leading-tight">
                      {currentUser.name}
                    </p>
                  </div>
                  <ChevronDown className="hidden sm:block w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>

                {showUserDropdown && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-2 w-60 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-50"
                  >
                    <div className="px-3.5 py-2.5 border-b border-slate-100 flex items-center gap-2.5">
                      {currentUser.avatarUrl ? (
                        <img
                          src={currentUser.avatarUrl}
                          alt=""
                          className="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-lg bg-slate-900 text-white font-bold text-sm flex items-center justify-center shrink-0">
                          {currentUser.name ? currentUser.name.charAt(0).toUpperCase() : 'U'}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate">{currentUser.name}</p>
                        <p className="text-[11px] text-slate-500 truncate">{currentUser.email}</p>
                      </div>
                    </div>

                    <div className="p-1">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setShowUserDropdown(false);
                          setShowEditProfileModal(true);
                        }}
                        className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2 transition-colors cursor-pointer"
                      >
                        <User className="w-3.5 h-3.5 text-slate-500" />
                        <span>Edit Profile</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={handleSignOutAll}
                        className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium text-rose-600 hover:bg-rose-50 flex items-center gap-2 transition-colors cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>{(isAdminAuthenticated && (!currentUser || currentUser.role === 'admin')) ? 'Sign Out & Lock Admin' : 'Sign Out'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowAuthModal(true)}
                className="px-3.5 py-1.5 sm:px-4 sm:py-2 rounded-full bg-blue-700 hover:bg-blue-800 text-white font-semibold text-[13px] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5 shrink-0" />
                <span>Sign In</span>
              </button>
            )}

            {/* Mobile & Tablet Drawer Toggle (< 1024px) */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-full text-slate-700 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Slide-Over Navigation Drawer (320px Phones through 1023px Tablets) */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation"
        >
          {/* Dimmed Backdrop */}
          <div
            className="fixed inset-0 bg-slate-900/45 sm:backdrop-blur-[2px]"
            onClick={() => setMobileMenuOpen(false)}
          />

          {/* Right Slide-Over Panel */}
          <div className="relative z-10 w-[85vw] max-w-[320px] h-[100dvh] bg-white border-l border-slate-200 shadow-2xl flex flex-col pb-safe">
            {/* Drawer Header */}
            <div className="h-14 px-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <EvalniumLogo size="sm" showSubtext={false} />
              <div className="flex items-center gap-1">
                <ThemeToggle />
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-2 rounded-full text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                  aria-label="Close navigation menu"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Scrollable Navigation Links */}
            <div className="flex-1 overflow-y-auto p-4 space-y-5">
              <div className="space-y-1">
                <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Navigation
                </p>

                <button
                  type="button"
                  onClick={() => navigateTo('user')}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${activeTab === 'user'
                      ? 'bg-blue-50 text-blue-700'
                      : 'text-slate-700 hover:bg-slate-100'
                    }`}
                >
                  <span className="flex items-center gap-2.5">
                    <BookOpen className={`w-4 h-4 ${activeTab === 'user' ? 'text-indigo-600' : 'text-slate-400'}`} />
                    <span>Exams</span>
                  </span>
                  <span className="text-xs font-mono font-semibold text-slate-500 bg-white border border-slate-200 px-2 py-0.5 rounded-md">
                    {totalQuizzesCount}
                  </span>
                </button>

                {currentUser && (
                  <button
                    type="button"
                    onClick={() => navigateTo('dashboard')}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${activeTab === 'dashboard'
                        ? 'bg-blue-50 text-blue-700'
                        : 'text-slate-700 hover:bg-slate-100'
                      }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <LayoutDashboard className={`w-4 h-4 ${activeTab === 'dashboard' ? 'text-indigo-600' : 'text-slate-400'}`} />
                      <span>Dashboard</span>
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => navigateTo('leaderboard')}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${activeTab === 'leaderboard'
                      ? 'bg-blue-50 text-blue-700'
                      : 'text-slate-700 hover:bg-slate-100'
                    }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Trophy className={`w-4 h-4 ${activeTab === 'leaderboard' ? 'text-amber-600' : 'text-slate-400'}`} />
                    <span>Rankings</span>
                  </span>
                  {!currentUser && !isAdminAuthenticated && (
                    <Lock className="w-3.5 h-3.5 text-slate-400" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => navigateTo('doubts')}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${activeTab === 'doubts'
                      ? 'bg-indigo-50 text-indigo-700'
                      : 'text-slate-700 hover:bg-slate-100'
                    }`}
                >
                  <span className="flex items-center gap-2.5">
                    <MessageSquare className="w-4 h-4 text-indigo-500" />
                    <span>Doubts &amp; Discussions</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => navigateTo('resources')}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${activeTab === 'resources'
                      ? 'bg-indigo-50 text-indigo-700'
                      : 'text-slate-700 hover:bg-slate-100'
                    }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Library className="w-4 h-4 text-indigo-500" />
                    <span>Resources &amp; Books</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => navigateTo('jobs')}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${activeTab === 'jobs'
                      ? 'bg-indigo-50 text-indigo-700'
                      : 'text-slate-700 hover:bg-slate-100'
                    }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Briefcase className="w-4 h-4 text-indigo-500" />
                    <span>LIS Jobs &amp; Events</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => navigateTo('tools')}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${activeTab === 'tools'
                      ? 'bg-blue-50 text-blue-700'
                      : 'text-slate-700 hover:bg-slate-100'
                    }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Wrench className="w-4 h-4 text-blue-600" />
                    <span>LIS Free Tools Hub</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => navigateTo('about')}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${activeTab === 'about'
                      ? 'bg-indigo-50 text-indigo-700'
                      : 'text-slate-700 hover:bg-slate-100'
                    }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Info className="w-4 h-4 text-indigo-500" />
                    <span>About Evalnium</span>
                  </span>
                </button>

                {isAdminVisible && (
                  <a
                    href="#/admin"
                    onClick={(e) => {
                      e.preventDefault();
                      navigateTo('admin');
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${activeTab === 'admin'
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        : 'text-emerald-700 hover:bg-emerald-50'
                      }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <ShieldCheck className="w-4 h-4 text-emerald-600" />
                      <span>Admin Studio</span>
                    </span>
                  </a>
                )}
              </div>
            </div>

            {/* Sticky Drawer Footer: Account & System Time */}
            <div className="p-4 border-t border-slate-200 bg-slate-50 space-y-3 shrink-0">
              {currentUser ? (
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2.5">
                    {currentUser.avatarUrl ? (
                      <img
                        src={currentUser.avatarUrl}
                        alt=""
                        className="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-lg bg-slate-900 text-white font-bold text-sm flex items-center justify-center shrink-0">
                        {currentUser.name ? currentUser.name.charAt(0).toUpperCase() : 'U'}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-slate-900 truncate">{currentUser.name}</p>
                      <p className="text-[11px] text-slate-500 truncate">{currentUser.email}</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        setShowEditProfileModal(true);
                      }}
                      className="px-3 py-2 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-100 flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <User className="w-3.5 h-3.5" />
                      <span>Profile</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleSignOutAll}
                      className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold hover:bg-rose-100 flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  {isAdminAuthenticated && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onAdminLogout();
                      }}
                      className="w-full px-3 py-2 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Exit Admin Studio</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setShowAuthModal(true);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-semibold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>Sign In / Register</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Authentication, Profile & About Modals (lazy-loaded on click) */}
      {showAuthModal && (
        <Suspense fallback={null}>
          <AuthModal isOpen={showAuthModal} onClose={() => setShowAuthModal(false)} />
        </Suspense>
      )}
      {showEditProfileModal && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
              <div className="bg-white rounded-xl border border-slate-200 px-5 py-4 shadow-xl flex items-center gap-3 text-xs font-semibold text-slate-700">
                <div className="w-4 h-4 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
                <span>Loading Profile...</span>
              </div>
            </div>
          }
        >
          <EditProfileModal isOpen={showEditProfileModal} onClose={() => setShowEditProfileModal(false)} />
        </Suspense>
      )}
      {showAboutModal && (
        <Suspense fallback={null}>
          <AboutModal isOpen={showAboutModal} onClose={() => setShowAboutModal(false)} />
        </Suspense>
      )}
    </>
  );
};
