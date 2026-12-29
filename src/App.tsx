import React, { useState, useEffect, useCallback } from 'react';
import { SCORING_VERSION } from './lib/sweepDisclosure';
import ImplementationRoadmap from './components/ImplementationRoadmap';
import { CheckerExplainer, CHECKER_TITLE, CHECKER_SEO_TITLE, CHECKER_DESCRIPTION, checkerFaqJsonLd } from './components/AeoChecker';
import { Search, ShieldCheck, Zap, BarChart3, AlertCircle, CheckCircle2, ArrowRight, Loader2, Globe, Cpu, Swords, Copy, Check, User as UserIcon, LogOut, History, CreditCard, LayoutDashboard, Settings, BookOpen, ShieldAlert, BarChart, Lock, Mail, FileText, Layout, ShoppingBag, Code, Info, ExternalLink, ChevronRight, ChevronDown, Share2, Linkedin } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { HelmetProvider } from 'react-helmet-async';
import { supabase, supabaseQuery, supabaseInsert, setAccessToken } from './supabase';

interface AppUser {
  id: string;
  email: string;
}
import { analyzeWebsite, performCompetitiveDuel, type AnalysisResult, type CompetitiveResult } from './services/geminiService';
import Auth from './components/Auth';
import Payments from './components/Payments';
import AdminDashboard from './components/AdminDashboard';
import UserGuide from './components/UserGuide';
import MarketingLanding from './components/MarketingLanding';
import PressKit from './components/PressKit';
import ContactModal from './components/ContactModal';
import SEO from './components/SEO';
import AdvancedAnalysisCards from './components/AdvancedAnalysisCards';
import CrawlerAccessCard from './components/CrawlerAccessCard';
import IndexCoverageCard from './components/IndexCoverageCard';
import SweepDashboard from './components/SweepDashboard';
import { ScoreVsSweepCard, CrossLink } from './components/ScoreVsSweepCard';
import { isAllZeroAnalysis, ALL_ZERO_BANNER } from './lib/inputSafety';
import { scoreRows } from './lib/scoreRows';
import { SCORE_VS_SWEEP } from './content/scoreVsSweep';
import { getOrganizationJsonLd, getWebSiteJsonLd, getBreadcrumbJsonLd, getPricingJsonLd } from './lib/json-ld';
import { applyNoOutcomeWording } from './lib/outcomeWording';

type View = 'analyzer' | 'checker' | 'sweeps' | 'history' | 'payments' | 'settings' | 'auth' | 'admin' | 'guide' | 'landing' | 'privacy' | 'terms' | 'press';

/** Views a signed-out visitor is entitled to sit on, so the auth reset never
 *  drags a public URL back to the homepage. Adding a public route means adding
 *  it here, to the path->view map, to public/sitemap.xml, and to ROUTES in
 *  scripts/prerender.mjs — the prerender gate fails the build if you forget. */
const PUBLIC_VIEWS: View[] = ['landing', 'privacy', 'terms', 'payments', 'guide', 'press', 'checker'];

// Simple GA4 Tracking Hook
const useGA4 = () => {
  const trackEvent = (eventName: string, params?: any) => {
    if ((window as any).gtag) {
      (window as any).gtag('event', eventName, params);
    }
    console.log(`[GA4] Event: ${eventName}`, params);
  };
  return { trackEvent };
};

// Error Boundary Component
class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean, errorInfo: any }> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorInfo: null };
  }

  static getDerivedStateFromError(error: any) {
    try {
      const info = JSON.parse(error.message);
      return { hasError: true, errorInfo: info };
    } catch {
      return { hasError: true, errorInfo: { error: error.message } };
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-zinc-50 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-zinc-200 rounded-3xl p-8 shadow-xl text-center">
            <div className="w-16 h-16 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-6">
              <ShieldAlert className="w-8 h-8 text-red-500" />
            </div>
            <h2 className="text-2xl font-bold mb-4">Security Access Error</h2>
            <p className="text-zinc-500 mb-6">
              {this.state.errorInfo?.error?.includes('insufficient permissions') 
                ? "Your account doesn't have the necessary permissions to access this data. This might be a temporary configuration issue."
                : "An unexpected error occurred while communicating with our database."}
            </p>
            
            {this.state.errorInfo && (
              <div className="bg-zinc-50 rounded-2xl p-4 text-left mb-6 overflow-hidden">
                <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest mb-2">Technical Details</p>
                <pre className="text-[10px] font-mono text-zinc-600 whitespace-pre-wrap break-all">
                  {JSON.stringify(this.state.errorInfo, null, 2)}
                </pre>
              </div>
            )}

            <button 
              onClick={() => window.location.reload()}
              className="w-full bg-zinc-900 text-white py-3 rounded-xl font-bold hover:bg-zinc-800 transition-all"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default function App() {
  const [user, setUser] = useState<AppUser | null>(null);
  const [userProfile, setUserProfile] = useState<any>(null);
  const [view, setView] = useState<View>('landing');
  const [guideType, setGuideType] = useState<'user' | 'faq' | 'summary'>('user');
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [freeUses, setFreeUses] = useState<number>(() => {
    const saved = localStorage.getItem('aeo_free_uses');
    return saved ? parseInt(saved) : 0;
  });
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [contactSubject, setContactSubject] = useState<string | undefined>(undefined);
  const openContact = (subject?: string) => { setContactSubject(subject); setContactOpen(true); };
  const { trackEvent } = useGA4();

  // WO-AEO-EIN-READY-001 item 9: the signed-out home page may be framed by einpresswire.com
  // (vercel.json). The browser keeps the session in storage the server never sees, so a signed-in
  // visitor inside any frame gets a link out instead of the app.
  const framedWhileSignedIn = !!user && typeof window !== 'undefined' && window.self !== window.top;

  const FREE_LIMIT = 3; // Free accounts: 3 analyses ever (founder, 14 Oct 2026); api/llm-generate counts (users.usage_count) and enforces it server-side

  const isAdmin = user?.email?.toLowerCase() === 'lindsay.hiebert@gmail.com' ||
                  user?.email?.toLowerCase() === 'liindsay.hiebert@gmail.com';

  // Stage 2: a one-time Day Pass grants 24h of full access without changing
  // subscription_status. hasActivePass is true while the pass is unexpired.
  const hasActivePass = !!userProfile?.report_pass_until &&
    new Date(userProfile.report_pass_until).getTime() > Date.now();
  // Single source of truth for "can see the paid cure".
  const isPaidUser = userProfile?.subscription_status?.toLowerCase() === 'pro' ||
                     userProfile?.subscription_status?.toLowerCase() === 'business' ||
                     isAdmin || hasActivePass;

  // Header tier badge: reflect an active Day Pass (with hours remaining), not just
  // subscription_status (a Day Pass leaves subscription_status as 'free').
  const subStatus = userProfile?.subscription_status?.toLowerCase();
  const passHoursLeft = hasActivePass
    ? Math.max(1, Math.ceil((new Date(userProfile!.report_pass_until).getTime() - Date.now()) / 3_600_000))
    : 0;
  const tierLabel = isAdmin ? 'Admin'
    : subStatus === 'pro' ? 'Pro'
    : subStatus === 'business' ? 'Business'
    : hasActivePass ? `Day Pass · ${passHoursLeft}h left`
    : 'Free';
  const tierDotClass = isAdmin ? 'bg-purple-500 animate-pulse'
    : (subStatus === 'pro' || subStatus === 'business') ? 'bg-emerald-500 animate-pulse'
    : hasActivePass ? 'bg-amber-500 animate-pulse'
    : 'bg-zinc-300';

  // Re-fetch the user profile from the DB (same path as auth init). Used after a
  // Stripe return so the entitlement the webhook just wrote (Day Pass / subscription)
  // shows up without a manual reload.
  const refreshProfile = useCallback(async () => {
    if (!user?.id) return;
    try {
      const { data: profiles } = await supabaseQuery('users', `select=*&id=eq.${user.id}`, 8000);
      if (profiles?.[0]) setUserProfile(profiles[0]);
    } catch (e) {
      console.error('[Profile] refresh failed:', e);
    }
  }, [user?.id]);

  useEffect(() => {
    const sessionId = new URLSearchParams(window.location.search).get('session_id');
    if (!sessionId || !user?.id) return;

    setShowSuccess(true);
    setTimeout(() => setShowSuccess(false), 6000);
    window.history.replaceState({}, '', window.location.pathname);
    trackEvent('purchase_success', { sessionId });

    // The Stripe webhook writes the entitlement asynchronously — poll a few times
    // so the UI reflects the real DB state (no fake "Pro", no manual reload).
    refreshProfile();
    const t1 = setTimeout(refreshProfile, 2500);
    const t2 = setTimeout(refreshProfile, 6000);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [user?.id, refreshProfile]);

  // Analyzer State
  const [url, setUrl] = useState('');
  const [competitorUrl, setCompetitorUrl] = useState('');
  const [isDuel, setIsDuel] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [duelResult, setDuelResult] = useState<CompetitiveResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // History State
  const [history, setHistory] = useState<any[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [isViewingHistory, setIsViewingHistory] = useState(false);
  // Sweep history (Citation Sweeps) — a second tab in the History view.
  const [historyTab, setHistoryTab] = useState<'analyses' | 'sweeps'>('analyses');
  const [sweepHistory, setSweepHistory] = useState<any[]>([]);
  // WO-AEO-MOBILE-HISTORY-001 Part B: when set, the Sweeps view renders a stored
  // sweep by id (from /sweeps?saved=<id>) instead of the run form — no re-run, $0.
  const [savedSweepId, setSavedSweepId] = useState<string | null>(null);
  const [loadingSweeps, setLoadingSweeps] = useState(false);

  // Where to land after sign-in: the checker page returns to itself (1 Nov 2026).
  const [returnView, setReturnView] = useState<View>('analyzer');

  const navigateTo = (newView: View) => {
    setView(newView);
    setIsMenuOpen(false);
    if (newView !== 'analyzer' && newView !== 'checker') {
      setIsViewingHistory(false);
    }
    // Leaving (or re-entering) Sweeps via nav drops any saved-sweep view so the
    // run form shows fresh — the saved view is only reached via a History "View".
    setSavedSweepId(null);
    const path = newView === 'privacy' ? '/privacy' : newView === 'terms' ? '/terms' : newView === 'checker' ? '/aeo-checker' : newView === 'analyzer' ? '/analyzer' : newView === 'history' ? '/history' : newView === 'sweeps' ? '/sweeps' : newView === 'payments' ? '/pricing' : newView === 'guide' ? '/guide' : '/';
    window.history.pushState({}, '', path);
    window.scrollTo(0, 0);
  };

  // WO-AEO-MOBILE-HISTORY-001 Part B: open a stored sweep from History (no re-run, $0).
  const handleViewSweepDetail = (s: any) => {
    setSavedSweepId(s.id);
    setView('sweeps');
    setIsMenuOpen(false);
    window.history.pushState({}, '', `/sweeps?saved=${s.id}`);
    window.scrollTo(0, 0);
  };

  useEffect(() => {
    const handlePath = () => {
      const path = window.location.pathname;
      if (path === '/privacy') setView('privacy');
      else if (path === '/terms') setView('terms');
      // Sep 7 2026: these paths existed in the sitemap and in the nav but were never
      // mapped here, so every one of them fell through to the landing view and served
      // a byte-identical copy of the homepage. Five URLs, one document — a duplicate
      // signal aimed at the engines this product measures, and our own pricing and
      // terms unreadable to anything that does not run JavaScript.
      else if (path === '/pricing') setView('payments');
      else if (path === '/guide') setView('guide');
      else if (path === '/press') setView('press');
      else if (path === '/aeo-checker') setView('checker');
      else if (path === '/analyzer') setView('analyzer');
      else if (path === '/history') setView('history');
      else if (path === '/sweeps') {
        // Deep-link / back-forward to a saved sweep view.
        const saved = new URLSearchParams(window.location.search).get('saved');
        setSavedSweepId(saved);
        setView('sweeps');
      } else if (path === '/' && view !== 'landing') {
        // Only auto-redirect if we're not explicitly on landing
        setSavedSweepId(null);
        if (user && view === 'auth') setView('analyzer');
      }
    };
    handlePath();
    window.addEventListener('popstate', handlePath);
    return () => window.removeEventListener('popstate', handlePath);
  }, [user]);

  useEffect(() => {
    // Safety timeout: if auth check takes more than 2 seconds, show the app anyway
    const timeout = setTimeout(() => {
      console.log('[Auth] Safety timeout fired — forcing app render');
      setIsAuthReady(true);
    }, 2000);

    const handleSession = async (session: any) => {
      try {
        if (session?.user) {
          // Cache the access token so REST helpers never need to call getSession()
          setAccessToken(session.access_token || null);
          const appUser: AppUser = { id: session.user.id, email: session.user.email || '' };
          setUser(appUser);

          try {
            // Fetch profile using direct REST API (bypasses Supabase client queuing issues)
            const { data: profiles, error: profileError } = await supabaseQuery(
              'users',
              `select=*&id=eq.${session.user.id}`,
              8000
            );
            console.log('[Auth] Profile fetch result:', { profiles: profiles?.length, error: profileError });

            const profile = profiles?.[0];

            if (profileError || !profile) {
              // No profile exists yet (e.g. Google OAuth first login) — create one
              const email = session.user.email || '';
              const isAdminEmail = email.toLowerCase() === 'lindsay.hiebert@gmail.com' ||
                                   email.toLowerCase() === 'liindsay.hiebert@gmail.com';
              const { data: newProfiles } = await supabaseInsert('users', {
                id: session.user.id,
                email,
                display_name: session.user.user_metadata?.display_name || session.user.user_metadata?.full_name || email.split('@')[0],
                role: isAdminEmail ? 'admin' : 'user',
                subscription_status: 'free',
              });
              if (newProfiles?.[0]) setUserProfile(newProfiles[0]);
            } else {
              setUserProfile(profile);
            }
          } catch (err) {
            console.error('[Auth] Error loading profile:', err);
          }

          trackEvent('login', { method: 'Supabase' });
          if (view === 'auth') {
            setView('analyzer');
          }
        } else {
          setAccessToken(null);
          setUser(null);
          setUserProfile(null);
          // FOUR PUBLIC URLS SERVED THE HOMEPAGE TO EVERY SIGNED-OUT VISITOR.
          //
          // This reset exists so an anonymous visitor does not sit on a signed-in
          // surface (analyzer, sweeps, history, admin). It had two defects.
          //
          // First, the allowlist named only privacy and terms, so /pricing, /guide
          // and /press were forced back to the landing view — /pricing being the page
          // that takes money. Second, it read `view` from the closure captured before
          // handlePath() had run, so the value was almost always 'landing' and the
          // guard never fired: privacy and terms were not reliably spared either.
          //
          // The result was the exact defect this product measures and sells against:
          // several URLs returning HTTP 200 with one byte-identical document. It also
          // made the Sep 7 path->view fix inert and made four prerender routes fail
          // on every build for eleven days, silently, because prerender is fail-open.
          //
          // Now: keep any PUBLIC view, reset only the signed-in ones, and read the
          // current value functionally so no stale closure can decide it.
          // WO-016: the static pages' header links to /analyzer, /sweeps and /history. A guest there
          // gets the free checker (analyzer) or the sign-in page (sweeps, history), not the homepage.
          setView((current) => (PUBLIC_VIEWS.includes(current) ? current : current === 'analyzer' ? 'checker' : current === 'sweeps' || current === 'history' ? 'auth' : 'landing'));
        }
      } catch (err) {
        console.error('[Auth] Unexpected error in handleSession:', err);
      } finally {
        setIsAuthReady(true);
      }
    };

    // Track if initial session has been handled to prevent double-firing
    let initialSessionHandled = false;

    // Check existing session immediately
    supabase.auth.getSession().then(({ data: { session } }) => {
      initialSessionHandled = true;
      return handleSession(session);
    }).catch((err) => {
      console.error('[Auth] getSession failed:', err);
      initialSessionHandled = true;
      setIsAuthReady(true);
    });

    // Listen for future auth changes (login, logout, token refresh)
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      // Skip the INITIAL_SESSION event if we already handled it via getSession()
      if (event === 'INITIAL_SESSION' && initialSessionHandled) return;
      await handleSession(session).catch((err) => {
        console.error('[Auth] onAuthStateChange error:', err);
        setIsAuthReady(true);
      });
    });

    return () => {
      clearTimeout(timeout);
      subscription.unsubscribe();
    };
  }, []);

  const fetchHistory = async (userId?: string) => {
    const id = userId || user?.id;
    console.log('[History] fetchHistory called with userId:', id);
    if (!id) {
      setLoadingHistory(false);
      setHistory([]);
      return;
    }
    setLoadingHistory(true);
    try {
      // Use direct REST API to bypass Supabase client issues
      // WO-AEO-TIER-LEAK-008: NEVER `select=*` here. `full_result` holds the whole
      // stored analysis, so a wildcard select shipped every past run's fixes to the
      // History tab in one response — readable in DevTools without opening a row.
      // The list needs only what the table renders; the detail view fetches the one
      // row it opens.
      const { data, error } = await supabaseQuery(
        'analysis_history',
        `select=id,url,score,citation_probability,created_at,is_duel,competitor_url,competitor_score&user_id=eq.${id}&order=created_at.desc&limit=20`,
        10000
      );
      console.log('[History] Query result:', { count: data?.length, error });
      if (error) throw new Error(error.message);
      setHistory(data || []);
    } catch (err) {
      console.error('[History] Error fetching history:', err);
      setHistory([]);
    }
    setLoadingHistory(false);
  };

  const fetchSweepHistory = async (userId?: string) => {
    const id = userId || user?.id;
    if (!id) { setLoadingSweeps(false); setSweepHistory([]); return; }
    setLoadingSweeps(true);
    try {
      const { data, error } = await supabaseQuery(
        'citation_sweeps',
        `select=*&user_id=eq.${id}&order=created_at.desc&limit=20`,
        10000
      );
      if (error) throw new Error(error.message);
      setSweepHistory(data || []);
    } catch (err) {
      console.error('[History] Error fetching sweep history:', err);
      setSweepHistory([]);
    }
    setLoadingSweeps(false);
  };

  useEffect(() => {
    if (view === 'history' && user?.id) {
      fetchHistory(user.id);
      fetchSweepHistory(user.id);
    } else if (view === 'history') {
      setLoadingHistory(false);
      setHistory([]);
      setSweepHistory([]);
    }
  }, [view, user?.id]);

  const fetchHtml = async (targetUrl: string) => {
    const response = await fetch('/api/fetch-site', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ 
        url: targetUrl,
        userId: user?.id
      }),
    });
    if (!response.ok) {
      const errData = await response.json();
      throw new Error(errData.error || `Failed to fetch ${targetUrl}`);
    }
    const { html, robotsTxt, llmsTxtFound, xRobotsTag, contentSignal, isCloudflare } = await response.json();
    return {
      html,
      crawler: {
        robotsTxt: robotsTxt ?? null,
        llmsTxtFound: !!llmsTxtFound,
        xRobotsTag: xRobotsTag ?? null,
        contentSignal: contentSignal ?? null,
        isCloudflare: !!isCloudflare,
      },
    };
  };

  // usage_count is counted and enforced on the server (api/llm-generate increments it once per site
  // scored; founder ruling, Nov 21 2026). The browser cannot write it, so after an analysis it
  // re-reads the count the server recorded, for the "x / 3 free checks" meter.
  const refreshUsageCount = async () => {
    if (!user) return;
    try {
      const { data } = await supabaseQuery('users', `id=eq.${user.id}&select=usage_count,last_analysis_at`);
      const row = Array.isArray(data) ? data[0] : null;
      if (row) setUserProfile((p: any) => (p ? { ...p, usage_count: row.usage_count, last_analysis_at: row.last_analysis_at } : p));
    } catch (err) {
      console.error('Error reading usage count:', err);
    }
  };

  const saveToHistory = async (res: any, urlToSave: string, compUrl?: string) => {
    if (!user) return;
    try {
      // Use direct REST API to bypass Supabase client issues
      const { error: insertError } = await supabaseInsert('analysis_history', {
        user_id: user.id,
        url: urlToSave,
        score: res.score,
        citation_probability: res.citationProbability,
        full_result: JSON.stringify(res),
        is_duel: !!compUrl,
        competitor_url: compUrl || null,
        competitor_score: res.competitorScore || null,
      });
      if (insertError) throw new Error(insertError.message);
      console.log('[History] Saved analysis to history');
    } catch (err) {
      console.error('Error saving to history:', err);
    }
  };

  // Graceful URL input: accept "example.com", "www.example.com", "http://…",
  // "https://…/path" — normalize to a canonical https:// URL. Returns '' if the
  // input can't be a real host.
  const normalizeUrl = (raw: string): string => {
    let s = (raw || '').trim().replace(/^@+/, '').replace(/\s+/g, '');
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) s = 'https://' + s.replace(/^\/+/, '');
    try {
      const u = new URL(s);
      if (!u.hostname.includes('.') || /\s/.test(u.hostname)) return '';
      return u.toString().replace(/\/$/, '');
    } catch {
      return '';
    }
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    const aUrl = normalizeUrl(url);
    if (!aUrl) {
      setError('Please enter a valid website — e.g. example.com, www.example.com, or https://example.com');
      return;
    }
    if (aUrl !== url) setUrl(aUrl); // reflect the cleaned URL back to the input
    const aCompetitor = isDuel && competitorUrl ? normalizeUrl(competitorUrl) : '';
    if (isDuel && competitorUrl && !aCompetitor) {
      setError('Please enter a valid competitor website.');
      return;
    }
    if (aCompetitor && aCompetitor !== competitorUrl) setCompetitorUrl(aCompetitor);

    // Guests must sign in — the free AEO score is a complimentary account benefit,
    // not anonymous. (A free account is a far better throttle than IP — anonymous
    // browsers/VPNs defeat IP — and it captures the lead.)
    if (!user) {
      setError('Sign in for your complimentary AEO score — free with an account.');
      setReturnView(view === 'checker' ? 'checker' : 'analyzer');
      setView('auth');
      return;
    }

    // Check Free Tier Limit (Day Pass also grants full access during its 24h window)
    const isPro = isPaidUser;

    // Check both local storage and database usage count for logged in users
    const effectiveUsageCount = user ? (userProfile?.usage_count || 0) : freeUses;

    if (!isPro && effectiveUsageCount >= FREE_LIMIT) {
      setError(`You've used your ${FREE_LIMIT} free checks. Start a Day Pass or a plan to keep going.`);
      setView(user ? 'payments' : 'auth');
      return;
    }

    setLoading(true);
    setError(null);
    setResult(null);
    setDuelResult(null);
    setIsViewingHistory(false);

    try {
      trackEvent('analysis_start', { isDuel, url: aUrl });
      if (isDuel && aCompetitor) {
        const [site1, site2] = await Promise.all([
          fetchHtml(aUrl),
          fetchHtml(aCompetitor)
        ]);
        const duel = await performCompetitiveDuel(aUrl, site1.html, aCompetitor, site2.html, site1.crawler, site2.crawler);
        setDuelResult(duel);
        setLoading(false);

        // Update free uses if not pro
        if (!isPro) {
          const newCount = freeUses + 1;
          setFreeUses(newCount);
          localStorage.setItem('aeo_free_uses', newCount.toString());
        }

        // Save to DB in background (don't block UI)
        if (user) {
          saveToHistory(
            {
              ...duel.user,
              competitorScore: duel.competitor.score
            },
            aUrl,
            aCompetitor
          ).catch(console.error);
          refreshUsageCount().catch(console.error);
        }
        trackEvent('analysis_complete', { type: 'duel', winner: duel.winner });
      } else {
        const site = await fetchHtml(aUrl);
        const analysis = await analyzeWebsite(aUrl, site.html, site.crawler);
        setResult(analysis);
        setLoading(false);

        // Update free uses if not pro
        if (!isPro) {
          const newCount = freeUses + 1;
          setFreeUses(newCount);
          localStorage.setItem('aeo_free_uses', newCount.toString());
        }

        // Save to DB in background (don't block UI)
        if (user) {
          saveToHistory(analysis, aUrl).catch(console.error);
          refreshUsageCount().catch(console.error);
        }
        trackEvent('analysis_complete', { type: 'single', score: analysis.score });
      }
    } catch (err: any) {
      console.error(err);
      setError(err.message || 'An unexpected error occurred');
      setLoading(false);
    }
  };

  const handleViewHistoryDetail = async (item: any) => {
    // The list no longer carries `full_result` (see fetchHistory), so fetch the one
    // row being opened. RLS scopes this to the owner, and what was stored is what
    // the caller was entitled to at run time — a free run stored a redacted object.
    let raw: string | undefined = item.full_result;
    if (!raw && item.id) {
      try {
        const { data: rows } = await supabaseQuery(
          'analysis_history',
          `select=full_result&id=eq.${item.id}`,
          10000
        );
        raw = rows?.[0]?.full_result;
      } catch { /* fall through to the saved-without-details message */ }
    }
    if (!raw) {
      setError('This analysis was saved without detailed results. Please re-run the analysis.');
      return;
    }
    try {
      const data = JSON.parse(raw);
      if (item.is_duel) {
        setDuelResult({
          user: applyNoOutcomeWording(data.user || data),
          competitor: applyNoOutcomeWording(data.competitor || { score: item.competitor_score, criteria: [], recommendations: [], summary: '', citationProbability: 0 }),
          verdict: data.verdict || 'Historical data only.',
          winner: data.winner || (item.score > item.competitor_score ? 'user' : 'competitor')
        });
        setResult(null);
        setUrl(item.url);
        setCompetitorUrl(item.competitor_url);
        setIsDuel(true);
      } else {
        // Saved before the Dec 29 2026 wording rule: re-checked on open, so no predicted outcome shows.
        setResult(applyNoOutcomeWording(data));
        setDuelResult(null);
        setUrl(item.url);
        setIsDuel(false);
      }
      setIsViewingHistory(true);
      setView('analyzer');
      window.scrollTo(0, 0);
    } catch (e) {
      console.error('Error parsing history detail:', e);
      setError('Could not load analysis details. This record might be from an older version.');
    }
  };

  const handleSignOut = () => {
    setAccessToken(null);
    setUser(null);
    setUserProfile(null);
    supabase.auth.signOut().catch(() => {});
    localStorage.clear();
    sessionStorage.clear();
    window.location.href = '/';
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (!isAuthReady) {
    return (
      <HelmetProvider>
        <div className="min-h-screen flex items-center justify-center bg-[#fafafa]">
          <Loader2 className="w-8 h-8 animate-spin text-zinc-900" />
        </div>
      </HelmetProvider>
    );
  }

  if (framedWhileSignedIn) {
    return (
      <div className="min-h-screen flex items-center justify-center p-8 text-center">
        <a href="https://aeoanalyzers.com/" target="_blank" rel="noopener noreferrer" className="px-6 py-3 bg-zinc-900 text-white rounded-xl font-bold">Open AEO Analyzers in a new tab</a>
      </div>
    );
  }

  const getBreadcrumbs = () => {
    const items = [{ name: 'Home', item: '/' }];
    if (view === 'guide') items.push({ name: 'User Guide', item: '/guide' });
    if (view === 'privacy') items.push({ name: 'Privacy Policy', item: '/privacy' });
    if (view === 'terms') items.push({ name: 'Terms of Service', item: '/terms' });
    if (view === 'analyzer') items.push({ name: 'AEO Analyzers', item: '/analyzer' });
    if (view === 'checker') items.push({ name: 'Free AEO Checker', item: '/aeo-checker' });
    return getBreadcrumbJsonLd(items);
  };

  return (
    <HelmetProvider>
      <ErrorBoundary>
        <div className="min-h-screen bg-[#fafafa] text-zinc-900 font-sans">
      {/* Success Message */}
      <AnimatePresence>
        {showSuccess && (
          <motion.div 
            initial={{ opacity: 0, y: -100 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -100 }}
            className="fixed top-20 left-1/2 -translate-x-1/2 z-50 bg-emerald-500 text-white px-6 py-3 rounded-2xl shadow-2xl flex items-center gap-3 font-bold"
          >
            <CheckCircle2 className="w-5 h-5" />
            {hasActivePass && subStatus !== 'pro' && subStatus !== 'business'
              ? 'Day Pass active — full access for 24 hours!'
              : 'Payment successful — your full access is unlocked!'}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header */}
      <header className="border-b border-zinc-200 bg-white/80 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-6 h-20 flex items-center justify-between">
          <div className="flex items-center gap-12">
            <button 
              onClick={() => navigateTo('landing')}
              aria-label="AEO Analyzers Home"
              className="flex items-center gap-3 hover:opacity-80 transition-all group"
            >
              <div className="bg-zinc-900 p-2 rounded-xl group-hover:rotate-6 transition-transform">
                <Cpu className="w-6 h-6 text-white" />
              </div>
              <div className="flex flex-col text-left">
                <span className="font-black text-xl tracking-tighter leading-none">AEO ANALYZERS</span>
                <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest">Answer Engine Optimization</span>
              </div>
            </button>
            
            <nav className="hidden lg:flex items-center gap-2">
              <NavButton active={view === 'landing'} onClick={() => navigateTo('landing')} icon={<Globe className="w-4 h-4" />} label="Why AEO?" />
              <NavButton active={view === 'checker'} onClick={() => navigateTo('checker')} icon={<Search className="w-4 h-4" />} label="Free AEO Checker" />
              {user && (
                <>
                  <div className="w-px h-6 bg-zinc-200 mx-2" />
                  <NavButton active={view === 'analyzer'} onClick={() => navigateTo('analyzer')} icon={<LayoutDashboard className="w-4 h-4" />} label="Analyzer" />
                  <NavButton active={view === 'sweeps'} onClick={() => navigateTo('sweeps')} icon={<BarChart3 className="w-4 h-4" />} label="Sweeps" />
                  <NavButton active={view === 'history'} onClick={() => navigateTo('history')} icon={<History className="w-4 h-4" />} label="History" />
                  <NavButton active={view === 'payments'} onClick={() => navigateTo('payments')} icon={<CreditCard className="w-4 h-4" />} label="Pricing" />
                </>
              )}
              <NavButton active={view === 'guide'} onClick={() => { setView('guide'); setGuideType('user'); }} icon={<BookOpen className="w-4 h-4" />} label="Resources" />
              <a href="/blog/" aria-label="Blog" className="px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest flex items-center gap-2.5 transition-all duration-300 text-zinc-700 hover:text-zinc-900 hover:bg-zinc-100">
                <FileText className="w-4 h-4" />
                Blog
              </a>
              {isAdmin && (
                <NavButton active={view === 'admin'} onClick={() => setView('admin')} icon={<ShieldAlert className="w-4 h-4" />} label="Admin" />
              )}
            </nav>
          </div>

          <div className="flex items-center gap-4">
            {user ? (
              <div className="flex items-center gap-4">
                <div className="hidden sm:flex flex-col items-end">
                  <span className="text-xs font-black text-zinc-900 uppercase tracking-tight">{userProfile?.display_name || user.email?.split('@')[0]}</span>
                  <div className="flex items-center gap-1.5">
                    <div className={`w-1.5 h-1.5 rounded-full ${tierDotClass}`} />
                    <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest">{tierLabel}</span>
                  </div>
                </div>
                <button 
                  onClick={handleSignOut}
                  aria-label="Sign Out"
                  className="p-2.5 hover:bg-zinc-100 rounded-xl transition-all text-zinc-400 hover:text-red-500"
                  title="Sign Out"
                >
                  <LogOut className="w-5 h-5" />
                </button>
                <button 
                  onClick={() => setIsMenuOpen(!isMenuOpen)}
                  aria-label={isMenuOpen ? "Close Menu" : "Open Menu"}
                  className="lg:hidden p-2.5 hover:bg-zinc-100 rounded-xl transition-all"
                >
                  {isMenuOpen ? <Check className="w-5 h-5" /> : <LayoutDashboard className="w-5 h-5" />}
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-3">
                <button 
                  onClick={() => setView('auth')}
                  className="hidden sm:block text-sm font-bold text-zinc-500 hover:text-zinc-900 px-4 py-2 transition-all"
                >
                  Sign In
                </button>
                <button 
                  onClick={() => setView('auth')}
                  className="bg-zinc-900 text-white px-6 py-2.5 rounded-xl text-sm font-bold hover:bg-zinc-800 transition-all shadow-lg shadow-zinc-900/20"
                >
                  Get Started
                </button>
                <button 
                  onClick={() => setIsMenuOpen(!isMenuOpen)}
                  aria-label="Toggle Menu"
                  className="lg:hidden p-2.5 hover:bg-zinc-100 rounded-xl transition-all"
                >
                  <LayoutDashboard className="w-5 h-5" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Mobile Menu */}
        <AnimatePresence>
          {isMenuOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="lg:hidden border-t border-zinc-100 bg-white overflow-hidden"
            >
              <div className="p-6 space-y-2">
                <NavButton active={view === 'landing'} onClick={() => navigateTo('landing')} icon={<Globe className="w-4 h-4" />} label="Why AEO?" />
              <NavButton active={view === 'checker'} onClick={() => navigateTo('checker')} icon={<Search className="w-4 h-4" />} label="Free AEO Checker" />
                {user && (
                  <>
                    <NavButton active={view === 'analyzer'} onClick={() => navigateTo('analyzer')} icon={<LayoutDashboard className="w-4 h-4" />} label="Analyzer" />
                    <NavButton active={view === 'sweeps'} onClick={() => navigateTo('sweeps')} icon={<BarChart3 className="w-4 h-4" />} label="Sweeps" />
                    <NavButton active={view === 'history'} onClick={() => navigateTo('history')} icon={<History className="w-4 h-4" />} label="History" />
                    <NavButton active={view === 'payments'} onClick={() => navigateTo('payments')} icon={<CreditCard className="w-4 h-4" />} label="Pricing" />
                  </>
                )}
                <NavButton active={view === 'guide'} onClick={() => { setView('guide'); setGuideType('user'); setIsMenuOpen(false); }} icon={<BookOpen className="w-4 h-4" />} label="Resources" />
                <a href="/blog/" aria-label="Blog" className="px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest flex items-center gap-2.5 transition-all duration-300 text-zinc-700 hover:text-zinc-900 hover:bg-zinc-100">
                  <FileText className="w-4 h-4" />
                  Blog
                </a>
                {isAdmin && (
                  <NavButton active={view === 'admin'} onClick={() => { setView('admin'); setIsMenuOpen(false); }} icon={<ShieldAlert className="w-4 h-4" />} label="Admin" />
                )}
                {!user && (
                  <button 
                    onClick={() => { setView('auth'); setIsMenuOpen(false); }}
                    className="w-full mt-4 bg-zinc-900 text-white px-6 py-3 rounded-xl text-sm font-bold"
                  >
                    Sign In / Get Started
                  </button>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      <main className="py-12 flex-1">
        <AnimatePresence mode="wait">
          {view === 'landing' && (
            <motion.div 
              key="landing"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              <MarketingLanding onGetStarted={() => setView(user ? 'analyzer' : 'auth')} />
            </motion.div>
          )}

          {view === 'auth' && !user && (
            <motion.div 
              key="auth"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <Auth onAuthSuccess={() => { const back = returnView; setReturnView('analyzer'); if (back === 'checker') window.history.replaceState({}, '', '/aeo-checker'); setView(back); }} />
            </motion.div>
          )}

          {view === 'payments' && (
            <motion.div 
              key="payments"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              {/* /pricing shipped with ZERO head tags — no title, no canonical, no
                  description — because this view rendered no SEO block, and with no
                  helmet title the prerender's title handling dropped the static one
                  too. Found Sep 19 2026 by checking the served document after the
                  route finally prerendered. Privacy, terms and the guide all had one;
                  the page that takes money did not. */}
              <SEO
                title="Pricing - AEO Analyzers"
                description="AEO Analyzers pricing: your AEO score and gaps are free. Unlock every fix — paste-ready schema, content rewrites and the full Word report — with a $29 Day Pass, or a Pro or Business plan."
                canonical="https://aeoanalyzers.com/pricing"
                jsonLd={getPricingJsonLd()}
              />
              <Payments
                user={user}
                userProfile={userProfile}
                onAuthRequired={() => setView('auth')}
                onContact={openContact}
              />
            </motion.div>
          )}

          {view === 'admin' && isAdmin && (
            <motion.div 
              key="admin"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <AdminDashboard />
            </motion.div>
          )}

          {view === 'guide' && (
            <motion.div 
              key="guide"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <UserGuide isAdmin={isAdmin} initialGuide={guideType as any} />
            </motion.div>
          )}

          {view === 'privacy' && (
            <motion.div 
              key="privacy"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="max-w-4xl mx-auto px-6 py-12"
            >
              <SEO 
                title="Privacy Policy - AEO Analyzers"
                description="Our commitment to your data privacy and how we handle your information at AEO Analyzers."
                author="Lindsay Hiebert"
                publishedDate="2026-03-22T00:00:00Z"
              />
              <div className="prose prose-zinc prose-sm md:prose-base max-w-none bg-white border border-zinc-200 rounded-[3rem] p-10 md:p-16 shadow-sm">
                <h1 className="text-4xl md:text-6xl font-bold mb-8 tracking-tight">Privacy Policy</h1>
                <p className="text-zinc-500 font-mono uppercase tracking-widest text-xs mb-12">Last updated: December 28, 2026</p>

                <section className="space-y-8">
                  <div>
                    <h2 className="text-2xl font-bold mb-4 text-zinc-900">Who operates AEO Analyzers</h2>
                    <p className="text-zinc-600 leading-relaxed">
                      AEO Analyzers is operated by PIGENAI LLC, a Missouri limited liability company in Kansas City, Missouri, United States. To reach us about privacy, use the <a href="/contact" className="underline">contact page</a>.
                    </p>
                  </div>

                  <div>
                    <h2 className="text-2xl font-bold mb-4 text-zinc-900">1. Data Collection & Analysis</h2>
                    <p className="text-zinc-600 leading-relaxed">
                      AEO Analyzers collects minimal personal data required to provide our analysis services. This includes your email address for account management and the URLs you submit for analysis. We do not store the full HTML content of analyzed sites beyond the duration of the analysis.
                    </p>
                  </div>

                  <div>
                    <h2 className="text-2xl font-bold mb-4 text-zinc-900">2. AI Processing & Privacy</h2>
                    <p className="text-zinc-600 leading-relaxed">
                      Our analysis is powered by the Google Gemini API. When you submit a URL, we fetch the public content and send a sanitized version to the LLM for reasoning. We do not use your proprietary data to train our models.
                    </p>
                    <p className="text-zinc-600 leading-relaxed mt-4">
                      A Citation Sweep sends your questions, your business name and your website address from our servers to the answer engines it asks: OpenAI (ChatGPT), Anthropic (Claude), Perplexity, Google (Gemini) and, on Pro and Business, xAI (Grok). It does not send your email address or account details to them. Each sweep's questions, answers and cited sources are stored in your account so you can read them.
                    </p>
                  </div>

                  <div>
                    <h2 className="text-2xl font-bold mb-4 text-zinc-900">Service providers</h2>
                    <p className="text-zinc-600 leading-relaxed">
                      Vercel hosts the site. Supabase provides sign-in and the database that holds your account, analyses and sweeps. Stripe processes payments. Resend delivers email, including messages sent through the contact page. Cloudflare Turnstile checks, in the background, that a person is sending the contact form; Cloudflare uses what it sees only to run that check. Google Fonts serves the typefaces this site loads.
                    </p>
                  </div>

                  <div>
                    <h2 className="text-2xl font-bold mb-4 text-zinc-900">3. Payment Information</h2>
                    <p className="text-zinc-600 leading-relaxed">
                      All payment processing is handled securely by Stripe. AEO Analyzers does not store your credit card details or sensitive financial information on our servers.
                    </p>
                  </div>

                  <div>
                    <h2 className="text-2xl font-bold mb-4 text-zinc-900">4. Cookies & Tracking</h2>
                    <p className="text-zinc-600 leading-relaxed">
                      We use essential browser storage for sign-in and session management. Every page loads Google Analytics 4 (from googletagmanager.com) for usage measurement. The site also records visits from AI crawlers on our own servers, by user agent; that record holds no personal data.
                    </p>
                    <p className="text-zinc-600 leading-relaxed mt-4">
                      Contact form: to stop floods we count messages for one hour with a one-way code made from your IP address; the IP address itself is not stored. The message we receive also names the website that sent you to us (its name only), the first page you opened here and any campaign tags in that page&rsquo;s address. Your browser keeps those two details in session storage until you close the tab. No cookie is set for this, and the message itself is not written to our server logs.
                    </p>
                  </div>

                  {/* Privacy v3, Shopify section: approved by the founder Dec 28 2026 with the corrected storefront password line. */}
                  <div id="shopify">
                    <h2 className="text-2xl font-bold mb-4 text-zinc-900">AEO Analyzers for Shopify</h2>
                    <div className="space-y-4 text-zinc-600 leading-relaxed">
                      <p><strong className="text-zinc-900">What the app can read.</strong> The app asks Shopify for two permissions: reading products and reading store content. It doesn&rsquo;t ask for customers, orders or payment details, and it never sees them.</p>
                      <p><strong className="text-zinc-900">Your storefront password.</strong> If your store is password protected, you can type its storefront password in the app so it can read your pages. The app sends it only to your own store, and only to open the pages you ask it to read. It stays in the open app page until you close or reload the app, so you don&rsquo;t have to type it again for each page. It is never saved: not in our database, not in our logs and not in your browser&rsquo;s storage.</p>
                      <p><strong className="text-zinc-900">What we store, and why.</strong></p>
                      <ul className="list-disc pl-6 space-y-2">
                        <li>Your store&rsquo;s Shopify address, name, plan and the access token Shopify issues to the app, so the app can work for you.</li>
                        <li>A count of the pages you audit and the citation checks you run, so your plan&rsquo;s monthly limits can be applied.</li>
                        <li>Your audit scores and advice, so you can see them again.</li>
                        <li>Each citation check: the questions you asked, the answers the engines gave and the sources they cited, so you can read and download the results.</li>
                        <li>A log of structured data you publish or remove, with the date of each change.</li>
                      </ul>
                      <p><strong className="text-zinc-900">Structured data you publish.</strong> When you approve a block, the app saves it in your store as app data. It appears on your storefront only while the AEO structured data switch is on in your theme. You can remove any block in the app at any time.</p>
                      <p><strong className="text-zinc-900">How long we keep it.</strong> We keep it while the app is installed. When you uninstall, we erase the store&rsquo;s access tokens at once. Shopify then sends us an erase request 48 hours later, and we delete everything we hold for your store, including stored answers.</p>
                      <p><strong className="text-zinc-900">Who processes it.</strong> Your store&rsquo;s public pages are scored by a language model, either Google Gemini, OpenAI or Anthropic. Your check questions are sent to the answer engines in your plan: ChatGPT (OpenAI), Claude (Anthropic), Perplexity, Gemini (Google) and Grok (xAI). We store the answers they return. Our database and hosting are provided by Supabase and Vercel.</p>
                      <p><strong className="text-zinc-900">Training.</strong> We do not use your store&rsquo;s data to train any model. The business terms of OpenAI (ChatGPT), Anthropic (Claude) and Perplexity say they don&rsquo;t train their models on content sent through their APIs. Google&rsquo;s terms say the same for paid Gemini API use. We have not confirmed xAI&rsquo;s terms for Grok, so we make no statement about how xAI uses what Grok is sent.</p>
                      <p><strong className="text-zinc-900">Email and reviews.</strong> We don&rsquo;t email merchants without consent, and we don&rsquo;t offer anything in exchange for reviews.</p>
                      <p><strong className="text-zinc-900">Billing.</strong> All charges are made by Shopify and appear on your Shopify bill. We never see your payment details.</p>
                      <p><strong className="text-zinc-900">Requests.</strong> Shopify forwards data requests and erase requests to us, and we answer them. The app holds no customer data, so a customer request has nothing to return or erase.</p>
                    </div>
                  </div>
                </section>

                <button onClick={() => navigateTo('landing')} className="mt-16 px-8 py-4 bg-zinc-900 text-white rounded-2xl font-bold hover:bg-zinc-800 transition-all flex items-center gap-2 w-fit">
                  <ArrowRight className="w-4 h-4 rotate-180" /> Back to Home
                </button>
              </div>
            </motion.div>
          )}

          {view === 'terms' && (
            <motion.div 
              key="terms"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="max-w-4xl mx-auto px-6 py-12"
            >
              <SEO 
                title="Terms of Service - AEO Analyzers"
                description="The rules and guidelines for using the AEO Analyzers platform."
                author="Lindsay Hiebert"
                publishedDate="2026-03-22T00:00:00Z"
              />
              <div className="prose prose-zinc prose-sm md:prose-base max-w-none bg-white border border-zinc-200 rounded-[3rem] p-10 md:p-16 shadow-sm">
                <h1 className="text-4xl md:text-6xl font-bold mb-8 tracking-tight">Terms of Service</h1>
                <p className="text-zinc-500 font-mono uppercase tracking-widest text-xs mb-12">Last updated: March 22, 2026</p>
                
                <section className="space-y-8">
                  <div>
                    <h2 className="text-2xl font-bold mb-4 text-zinc-900">1. Acceptance of Terms</h2>
                    <p className="text-zinc-600 leading-relaxed">
                      AEO Analyzers is operated by PIGENAI LLC, a Missouri limited liability company in Kansas City, Missouri, United States. By accessing AEO Analyzers, you agree to be bound by these Terms. Our service is provided "as is," and we make no guarantees regarding the absolute accuracy of AI-generated scores, as search algorithms and LLM behaviors change frequently.
                    </p>
                  </div>

                  <div>
                    <h2 className="text-2xl font-bold mb-4 text-zinc-900">2. Usage Limits</h2>
                    <p className="text-zinc-600 leading-relaxed">
                      Free accounts include three AEO analyses in total. Pro and Business users are subject to the monthly limits defined in their respective tiers. Attempting to bypass these limits via automated scripts or multiple accounts is a violation of these terms.
                    </p>
                  </div>

                  <div>
                    <h2 className="text-2xl font-bold mb-4 text-zinc-900">3. Intellectual Property</h2>
                    <p className="text-zinc-600 leading-relaxed">
                      The AEO Analyzers platform, including its proprietary scoring algorithms and UI design, is the property of PIGENAI LLC. You retain all rights to the website content you submit for analysis.
                    </p>
                  </div>

                  <div>
                    <h2 className="text-2xl font-bold mb-4 text-zinc-900">4. Termination</h2>
                    <p className="text-zinc-600 leading-relaxed">
                      We reserve the right to terminate or suspend access to our service immediately, without prior notice, for any breach of these Terms.
                    </p>
                  </div>
                </section>

                <button onClick={() => navigateTo('landing')} className="mt-16 px-8 py-4 bg-zinc-900 text-white rounded-2xl font-bold hover:bg-zinc-800 transition-all flex items-center gap-2 w-fit">
                  <ArrowRight className="w-4 h-4 rotate-180" /> Back to Home
                </button>
              </div>
            </motion.div>
          )}

          {view === 'press' && (
            <motion.div 
              key="press"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <PressKit />
            </motion.div>
          )}

          {view === 'sweeps' && (
            <motion.div
              key="sweeps"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="px-6"
            >
              <SweepDashboard
                onUpgrade={() => navigateTo('payments')}
                isAdmin={isAdmin}
                isPaidUser={isPaidUser}
                planPanel={subStatus === 'pro' || subStatus === 'business' ? 'v1.2' : 'v1.1'}
                recordEnabled={isAdmin || subStatus === 'pro' || subStatus === 'business'}
                onOpenAnalyzer={() => navigateTo('analyzer')}
                savedSweepId={savedSweepId}
                onBackToHistory={() => { setSavedSweepId(null); setView('history'); window.history.pushState({}, '', '/'); window.scrollTo(0, 0); }}
              />
            </motion.div>
          )}

          {view === 'history' && user && (
            <motion.div
              key="history"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="max-w-5xl mx-auto px-6"
            >
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-3xl font-bold tracking-tight">History</h2>
                <button
                  onClick={() => { fetchHistory(); fetchSweepHistory(); }}
                  disabled={loadingHistory || loadingSweeps}
                  className="p-2 hover:bg-zinc-100 rounded-full transition-all"
                >
                  <Loader2 className={`w-5 h-5 ${(loadingHistory || loadingSweeps) ? 'animate-spin' : ''}`} />
                </button>
              </div>
              {/* Tabs: analyses (single-page AEO scores) vs citation sweeps */}
              <div className="flex gap-2 mb-6">
                <button
                  onClick={() => setHistoryTab('analyses')}
                  className={`px-4 py-2 rounded-xl text-sm font-bold transition ${historyTab === 'analyses' ? 'bg-zinc-900 text-white shadow' : 'border border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50'}`}
                >
                  Analyses
                </button>
                <button
                  onClick={() => setHistoryTab('sweeps')}
                  className={`px-4 py-2 rounded-xl text-sm font-bold transition ${historyTab === 'sweeps' ? 'bg-zinc-900 text-white shadow' : 'border border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50'}`}
                >
                  Citation Sweeps
                </button>
              </div>

              {historyTab === 'analyses' && (loadingHistory ? (
                <div className="flex items-center justify-center py-20">
                  <Loader2 className="w-8 h-8 animate-spin text-zinc-300" />
                </div>
              ) : history.length > 0 ? (
                <div className="bg-white border border-zinc-200 rounded-3xl overflow-hidden shadow-sm">
                  {/* Mobile: the table scrolls sideways inside the card instead of clipping columns (iPhone QA Sep 7). */}
                  <div className="overflow-x-auto">
                  <table className="w-full min-w-[900px] text-left">
                    <thead className="bg-zinc-50 border-b border-zinc-100">
                      <tr>
                        <th className="px-6 py-4 text-xs font-bold text-zinc-400 uppercase tracking-widest">Website</th>
                        <th className="px-6 py-4 text-xs font-bold text-zinc-400 uppercase tracking-widest">Score</th>
                        <th className="px-6 py-4 text-xs font-bold text-zinc-400 uppercase tracking-widest">Citation Readiness</th>
                        <th className="px-6 py-4 text-xs font-bold text-zinc-400 uppercase tracking-widest">Date</th>
                        <th className="px-6 py-4 text-xs font-bold text-zinc-400 uppercase tracking-widest">Type</th>
                        <th className="px-6 py-4 text-xs font-bold text-zinc-400 uppercase tracking-widest"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {history.map((item) => (
                        <tr 
                          key={item.id} 
                          onClick={() => handleViewHistoryDetail(item)}
                          className="hover:bg-zinc-50 transition-all cursor-pointer group"
                        >
                          <td className="px-6 py-4 font-medium text-sm text-zinc-900 truncate max-w-[200px] flex items-center gap-2">
                            {item.url}
                            <ChevronRight className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-all text-zinc-400" />
                          </td>
                          <td className="px-6 py-4">
                            <span className="font-bold text-sm">{item.score}</span>
                          </td>
                          <td className="px-6 py-4">
                            <span className="text-sm text-emerald-600 font-bold">{item.citation_probability}%</span>
                          </td>
                          <td className="px-6 py-4 text-xs text-zinc-500">
                            {new Date(item.created_at).toLocaleDateString()}
                          </td>
                          <td className="px-6 py-4">
                            <span className={`text-[10px] font-bold px-2 py-1 rounded-full uppercase tracking-tighter ${item.is_duel ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-500'}`}>
                              {item.is_duel ? 'Duel' : 'Single'}
                            </span>
                          </td>
                          <td className="px-6 py-4">
                            <span className="text-xs font-bold text-zinc-400 group-hover:text-zinc-900 transition-all flex items-center gap-1">
                              View <ChevronRight className="w-3 h-3" />
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                </div>
              ) : (
                <div className="text-center py-20 bg-white border border-zinc-200 rounded-3xl border-dashed">
                  <p className="text-zinc-400">No analysis history found. Start by analyzing a website!</p>
                </div>
              ))}

              {historyTab === 'sweeps' && (loadingSweeps ? (
                <div className="flex items-center justify-center py-20">
                  <Loader2 className="w-8 h-8 animate-spin text-zinc-300" />
                </div>
              ) : sweepHistory.length > 0 ? (
                <div className="bg-white border border-zinc-200 rounded-3xl overflow-hidden shadow-sm">
                  {/* WO-INTEGRITY-002 B7: these figures are the AS-STORED summary; opening a
                      sweep re-scores from stored transcripts (errored runs excluded, branded
                      false-positives corrected), so a row and its opened view can differ. */}
                  <p className="px-6 pt-4 text-xs text-zinc-500">Figures below are pooled across engines over <b>search-grounded runs only</b> — the same basis as the opened view and the downloaded report. Answers given from the model's memory are unmeasured, not zero, and are excluded. <b>Open a sweep to see the re-scored numbers</b> — errored runs are excluded and branded false-positives corrected on open, so an older row may read higher than its opened view.</p>
                  <div className="overflow-x-auto">
                  <table className="w-full min-w-[900px] text-left">
                    <thead className="bg-zinc-50 border-b border-zinc-100">
                      <tr>
                        <th className="px-6 py-4 text-xs font-bold text-zinc-400 uppercase tracking-widest">Domain</th>
                        <th className="px-6 py-4 text-xs font-bold text-zinc-400 uppercase tracking-widest">Branded</th>
                        <th className="px-6 py-4 text-xs font-bold text-zinc-400 uppercase tracking-widest">Category</th>
                        {isAdmin && <th className="px-6 py-4 text-xs font-bold text-zinc-400 uppercase tracking-widest">Cost</th>}
                        <th className="px-6 py-4 text-xs font-bold text-zinc-400 uppercase tracking-widest">Date</th>
                        <th className="px-6 py-4 text-xs font-bold text-zinc-400 uppercase tracking-widest">Scoring</th>
                        <th className="px-6 py-4 text-xs font-bold text-zinc-400 uppercase tracking-widest"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {sweepHistory.map((s) => {
                        // POOLED, not averaged — and unmeasured engines are excluded.
                        //
                        // This list previously took an unweighted mean of each engine's
                        // percentage. Two problems compounded. An engine that answered every
                        // category question from memory has ZERO search-grounded runs, and
                        // `aggregateSweep` reports its citationWinPct as 0 rather than null —
                        // so a non-measurement entered the average as a real zero. Averaging
                        // percentages then weighted an engine with 15 grounded runs the same
                        // as one with none.
                        //
                        // On a real sweep that read 27% here against 53% in the opened view
                        // and the report: claude 1/15, perplexity 15/15, and two engines at
                        // 0/0 counted as 0%. Pooling the runs gives 16/30 = 53%, which is what
                        // the scorecard, the saved view and the downloaded report all use.
                        // The list is now on the same basis as everything else.
                        const engines = (s.summary?.engines || []) as Array<{
                          retrievabilityPct?: number; citationWinPct?: number;
                          brandedRuns?: number; brandedCited?: number;
                          categoryRuns?: number; categoryCited?: number;
                          // WO-004: accuracy-when-named counts, stored with the summary when a site snapshot existed
                        }>;
                        const pooled = (citedKey: 'brandedCited' | 'categoryCited', runsKey: 'brandedRuns' | 'categoryRuns') => {
                          const runs = engines.reduce((a, e) => a + (e[runsKey] || 0), 0);
                          if (!runs) return null; // nothing measured — never render this as 0%
                          const cited = engines.reduce((a, e) => a + (e[citedKey] || 0), 0);
                          return Math.round((cited / runs) * 100);
                        };
                        const branded = pooled('brandedCited', 'brandedRuns');
                        const category = pooled('categoryCited', 'categoryRuns');
                        return (
                          <tr
                            key={s.id}
                            onClick={() => handleViewSweepDetail(s)}
                            role="button"
                            tabIndex={0}
                            aria-label={`View saved sweep for ${s.domain}`}
                            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleViewSweepDetail(s); } }}
                            className="hover:bg-zinc-50 focus:bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-teal-500 transition-all cursor-pointer group"
                          >
                            <td className="px-6 py-4 font-medium text-sm text-zinc-900 truncate max-w-[220px] flex items-center gap-2">
                              {s.domain}
                              <ChevronRight className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-all text-zinc-400" />
                            </td>
                            <td className="px-6 py-4"><span className="text-sm font-bold">{branded === null ? '—' : `${branded}%`}</span>{(() => { const a = (s.summary as { accuracyWhenNamed?: { accurate: number; named: number } } | undefined)?.accuracyWhenNamed; return a && a.named ? <span className="block text-[11px] text-zinc-500" title="Described accurately when named">accurate {a.accurate}/{a.named}</span> : null; })()}</td>
                            <td className="px-6 py-4"><span className={`text-sm font-bold ${category && category >= 50 ? 'text-emerald-600' : category ? 'text-amber-600' : 'text-zinc-500'}`}>{category === null ? '—' : `${category}%`}</span></td>
                            {isAdmin && <td className="px-6 py-4 text-xs text-zinc-500">${Number(s.total_cost_usd || 0).toFixed(2)}</td>}
                            <td className="px-6 py-4 text-xs text-zinc-500">{new Date(s.created_at).toLocaleDateString()}</td>
                            {/* WO-AEO-PRODUCT-FIXES-003 §4.2: which rules this row was scored under. */}
                            <td className="px-6 py-4 text-[11px]" title={s.rescore_note || undefined}>{s.scoring_version === SCORING_VERSION ? <span className="text-emerald-700 font-semibold">current rules</span> : <span className="text-amber-700 font-semibold">older rules · re-scored on open</span>}{s.rescore_note && <span className="block text-zinc-500">updated on open</span>}</td>
                            <td className="px-6 py-4">
                              <span className="text-xs font-bold text-zinc-400 group-hover:text-zinc-900 transition-all flex items-center gap-1">
                                View <ChevronRight className="w-3 h-3" />
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  </div>
                </div>
              ) : (
                <div className="text-center py-20 bg-white border border-zinc-200 rounded-3xl border-dashed">
                  <p className="text-zinc-400">No citation sweeps yet — run one from the Sweeps tab.</p>
                </div>
              ))}
            </motion.div>
          )}

          {(view === 'analyzer' || view === 'checker') && (
            <motion.div 
              key={view}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              {view === 'checker' ? (
                <SEO title={CHECKER_SEO_TITLE} description={CHECKER_DESCRIPTION} canonical="https://aeoanalyzers.com/aeo-checker" author="Lindsay Hiebert" publishedDate="2026-11-01T00:00:00Z" jsonLd={checkerFaqJsonLd()} />
              ) : (
              <SEO 
                title="AEO Analyzers - Score Your Website"
                description="Analyze your website's performance in AI search results and get actionable insights to improve your citations."
                author="Lindsay Hiebert"
                publishedDate="2026-03-22T00:00:00Z"
              />
              )}
              <div className="max-w-5xl mx-auto px-6">
                {isViewingHistory && (
                  <div className="mb-8 flex items-center justify-between bg-zinc-50 border border-zinc-200 rounded-2xl px-6 py-4">
                    <div className="flex items-center gap-3">
                      <History className="w-5 h-5 text-zinc-400" />
                      <div>
                        <span className="text-sm font-bold text-zinc-900">Viewing Saved Analysis</span>
                        <span className="text-xs text-zinc-500 ml-2">{url}</span>
                      </div>
                    </div>
                    <button
                      onClick={() => setView('history')}
                      className="flex items-center gap-2 text-zinc-500 hover:text-zinc-900 transition-all font-bold text-sm bg-white border border-zinc-200 px-4 py-2 rounded-xl"
                    >
                      <ArrowRight className="w-4 h-4 rotate-180" />
                      Back to History
                    </button>
                  </div>
                )}
                {/* Hero Section */}
                <section className="text-center mb-16">
                  <motion.div
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="inline-block px-4 py-1.5 bg-zinc-100 text-zinc-600 rounded-full text-xs font-bold mb-6 uppercase tracking-wider"
                  >
                    {view === 'checker' ? 'AEO Analyzers · Free' : 'The Fixes — Not Just a Score.'}
                  </motion.div>
                  <motion.h1 
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="text-5xl md:text-6xl font-bold tracking-tight mb-6"
                  >
                    {view === 'checker' ? CHECKER_TITLE : <>Secure your <span className="text-zinc-500">AI Citation.</span></>}
                  </motion.h1>
                  <motion.p 
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.1 }}
                    className="text-zinc-500 text-lg max-w-2xl mx-auto mb-10"
                  >
                    {view === 'checker'
                      ? 'Enter your site. The checker reads your live page the way answer-engine crawlers do and scores how ready it is to be read and cited, with every gap named.'
                      : 'We score how ready your page is to be read and cited by AI answer engines, and give you the fixes.'}
                  </motion.p>

                  <motion.form 
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.2 }}
                    onSubmit={handleAnalyze}
                    className="max-w-3xl mx-auto space-y-6"
                  >
                    <div className={`grid gap-2 p-2 bg-white border-2 border-zinc-900 rounded-[2rem] shadow-2xl focus-within:ring-8 focus-within:ring-zinc-900/5 transition-all ${isDuel ? 'md:grid-cols-2' : 'grid-cols-1'}`}>
                      <div className="flex items-center pl-4 border-r border-zinc-100 last:border-0">
                        <Globe className="w-6 h-6 text-zinc-400 mr-4" />
                        <input
                          type="text"
                          inputMode="url"
                          autoCapitalize="none"
                          autoCorrect="off"
                          spellCheck={false}
                          placeholder="Your website — e.g. example.com"
                          aria-label="Your Website URL"
                          className="w-full bg-transparent border-none focus:ring-0 text-zinc-900 font-bold placeholder:text-zinc-300 py-4 text-lg"
                          value={url}
                          onChange={(e) => setUrl(e.target.value)}
                          required
                        />
                      </div>
                      {isDuel && (
                        <div className="flex items-center pl-4">
                          <Swords className="w-6 h-6 text-zinc-400 mr-4" />
                          <input
                            type="text"
                            inputMode="url"
                            autoCapitalize="none"
                            autoCorrect="off"
                            spellCheck={false}
                            placeholder="Competitor URL"
                            aria-label="Competitor URL"
                            className="w-full bg-transparent border-none focus:ring-0 text-zinc-900 font-bold placeholder:text-zinc-300 py-4 text-lg"
                            value={competitorUrl}
                            onChange={(e) => setCompetitorUrl(e.target.value)}
                            required
                          />
                        </div>
                      )}
                    </div>

                    {/* Usage Progress for Free Users only — hidden for admins and
                        Pro/Business (who are exempt from the limit). The count is
                        clamped to the limit so it never shows a nonsensical value
                        like "15 / 1" for exempt/grandfathered accounts. */}
                    {user && !isPaidUser && (
                      <div className="max-w-xs mx-auto">
                        <div className="flex justify-between text-[10px] font-black uppercase tracking-widest text-zinc-400 mb-2">
                          <span>Free Usage</span>
                          <span>{Math.min(userProfile?.usage_count || 0, FREE_LIMIT)} / {FREE_LIMIT}</span>
                        </div>
                        <div className="h-1.5 w-full bg-zinc-100 rounded-full overflow-hidden">
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${Math.min(((userProfile?.usage_count || 0) / FREE_LIMIT) * 100, 100)}%` }}
                            className="h-full bg-zinc-900"
                          />
                        </div>
                      </div>
                    )}
                    <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
                      <button 
                        type="submit"
                        disabled={loading}
                        aria-label={isDuel ? 'Start Competitive Duel' : 'Analyze AEO Score'}
                        className="w-full sm:w-auto bg-zinc-900 text-white px-10 py-4 rounded-xl font-bold hover:bg-zinc-800 transition-all shadow-lg shadow-zinc-900/20 flex items-center justify-center gap-2"
                      >
                        {loading ? (
                          <>
                            <Loader2 className="w-5 h-5 animate-spin" />
                            Running AI Analysis...
                          </>
                        ) : (
                          <>
                            {isDuel ? 'Start Competitive Duel' : 'Analyze AEO Score'}
                            <ArrowRight className="w-5 h-5" />
                          </>
                        )}
                      </button>
                      <button 
                        type="button"
                        onClick={() => setIsDuel(!isDuel)}
                        aria-label={isDuel ? 'Switch to Single Analysis' : 'Switch to Competitive Duel'}
                        className={`w-full sm:w-auto px-8 py-4 rounded-xl font-bold transition-all flex items-center justify-center gap-2 border ${isDuel ? 'bg-zinc-100 border-zinc-200 text-zinc-900' : 'bg-white border-zinc-200 text-zinc-500 hover:border-zinc-900'}`}
                      >
                        <Swords className="w-5 h-5" />
                        {isDuel ? 'Single Analysis' : 'Competitive Duel'}
                      </button>
                    </div>
                  </motion.form>

                  {error && (
                    <motion.div
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      className="mt-6 p-4 bg-red-50 border border-red-100 rounded-xl flex flex-col items-center gap-3 text-red-600 text-sm max-w-lg mx-auto"
                    >
                      <div className="flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        {error}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => { setError(null); handleAnalyze(e as any); }}
                        className="px-4 py-2 bg-red-600 text-white rounded-lg text-xs font-bold hover:bg-red-700 transition-all"
                      >
                        Retry Analysis
                      </button>
                    </motion.div>
                  )}
                </section>

                {/* Duel Results */}
                <AnimatePresence mode="wait">
                  {duelResult && (
                    <motion.div 
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="space-y-8"
                    >
                      <div className="bg-zinc-900 text-white rounded-3xl p-8 shadow-2xl relative overflow-hidden">
                        <div className="absolute top-0 right-0 p-8 opacity-10">
                          <Swords className="w-48 h-48" />
                        </div>
                        <div className="relative z-10">
                          <h2 className="text-3xl font-bold mb-4">The Verdict</h2>
                          <p className="text-xl text-zinc-300 leading-relaxed max-w-3xl">
                            "{duelResult.verdict}"
                          </p>
                          <div className="mt-8 flex items-center gap-4">
                            <div className={`px-6 py-2 rounded-full font-bold uppercase tracking-widest text-sm ${duelResult.winner === 'user' ? 'bg-emerald-500 text-white' : 'bg-zinc-700 text-zinc-400'}`}>
                              {duelResult.winner === 'user' ? '🏆 You are Winning' : 'You are Trailing'}
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                        <ScoreCard title="Your Site" result={duelResult.user} isWinner={duelResult.winner === 'user'} />
                        <ScoreCard title="Competitor" result={duelResult.competitor} isWinner={duelResult.winner === 'competitor'} />
                      </div>

                      <ShareResults 
                        score={duelResult.user.score} 
                        citationProbability={duelResult.user.citationProbability} 
                        isDuel={true} 
                      />
                    </motion.div>
                  )}

                  {/* Single Result */}
                  {result && !duelResult && (
                    <motion.div 
                      initial={{ opacity: 0, scale: 0.95 }}
                      animate={{ opacity: 1, scale: 1 }}
                      className="space-y-8"
                    >
                      {/* UX-CLARITY-001: all-zeros sanity banner — a confident verdict on a
                          domain that returned no analyzable content is a fidelity miss. */}
                      {isAllZeroAnalysis(result) && (
                        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 text-sm text-amber-900 flex items-start gap-2">
                          <span aria-hidden>⚠️</span>
                          <span>{ALL_ZERO_BANNER}</span>
                        </div>
                      )}

                      {/* UX-CLARITY-001: Score-vs-Sweep orientation + cross-link to the Sweep. */}
                      <div className="space-y-3">
                        <p className="text-sm text-teal-700 font-medium">{SCORE_VS_SWEEP.tagline.analyzer}</p>
                        <ScoreVsSweepCard />
                        <div><CrossLink to="sweep" onClick={() => navigateTo('sweeps')} /></div>
                      </div>

                      {/* Crawler access — foundational, rendered first */}
                      <CrawlerAccessCard
                        crawlerAccess={result.crawlerAccess}
                        scoreBeforeCap={result.scoreBeforeCrawlerCap}
                        cappedScore={result.score}
                      />

                      {/* Index coverage — allowed-to-crawl ≠ visible-and-found */}
                      <IndexCoverageCard indexCoverage={result.indexCoverage} />

                      {/* Score & Citation Probability */}
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                        <div className="md:col-span-1 bg-white border border-zinc-200 rounded-3xl p-8 flex flex-col items-center justify-center text-center shadow-sm">
                          <div className="relative w-32 h-32 flex items-center justify-center mb-4">
                            <CircularProgress score={result.score} />
                            <span className="absolute text-4xl font-bold">{result.score}</span>
                          </div>
                          <h3 className="text-xl font-bold mb-2">AEO Score</h3>
                          <p className="text-sm text-zinc-500">Answer Engine Optimization</p>
                        </div>

                        <div className="md:col-span-1 bg-zinc-900 text-white border border-zinc-800 rounded-3xl p-8 flex flex-col items-center justify-center text-center shadow-xl">
                          <div className="relative w-32 h-32 flex items-center justify-center mb-4">
                            <CircularProgress score={result.citationProbability} color="text-emerald-500" />
                            <span className="absolute text-4xl font-bold text-emerald-500">{result.citationProbability}%</span>
                          </div>
                          <h3 className="text-xl font-bold mb-2">Citation Readiness</h3>
                          <p className="text-sm text-zinc-400">Technical-readiness estimate — not a measured citation rate (run a Citation Sweep to measure that)</p>
                        </div>

                        <div className="md:col-span-1 bg-white border border-zinc-200 rounded-3xl p-8 shadow-sm flex flex-col justify-center">
                          <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
                            <Zap className="w-5 h-5 text-zinc-900" />
                            Summary
                          </h3>
                          <p className="text-zinc-600 text-sm leading-relaxed">
                            {result.summary}
                          </p>
                        </div>
                      </div>

                      <ShareResults
                        score={result.score}
                        citationProbability={result.citationProbability}
                      />

                      {/* Score Rating Explainer */}
                      <ScoreRatingExplainer score={result.score} citationProbability={result.citationProbability} />

                      {/* Score Formula Breakdown */}
                      {result.scoreBreakdown && (
                        <div className="bg-white border border-zinc-200 rounded-3xl p-8 shadow-sm">
                          <h3 className="font-bold text-lg mb-6 flex items-center gap-2">
                            <BarChart className="w-5 h-5 text-zinc-900" />
                            Score Formula
                          </h3>
                          <div className="grid grid-cols-2 md:grid-cols-4 gap-6 mb-6">
                            {([
                              { label: 'Entity', value: result.scoreBreakdown.entity, weight: '30%', desc: 'Schema.org & Identity' },
                              { label: 'Density', value: result.scoreBreakdown.density, weight: '30%', desc: 'Facts & Statistics' },
                              { label: 'Clarity', value: result.scoreBreakdown.clarity, weight: '20%', desc: 'Direct Answerability' },
                              { label: 'Structure', value: result.scoreBreakdown.structure, weight: '20%', desc: 'Semantic HTML' },
                            ] as const).map((item) => (
                              <div key={item.label} className="text-center bg-zinc-50 border border-zinc-300 rounded-2xl p-4 shadow-sm">
                                <div className="text-3xl font-black text-zinc-900">{item.value}</div>
                                <div className="text-sm font-bold text-zinc-900 mt-1">{item.label}</div>
                                <div className="text-[10px] font-bold text-zinc-800 uppercase tracking-widest">{item.weight} weight</div>
                                <div className="mt-2 h-2 w-full bg-zinc-200 rounded-full overflow-hidden">
                                  <div className="h-full bg-zinc-900 rounded-full transition-all" style={{ width: `${item.value}%` }} />
                                </div>
                                <div className="text-[11px] text-zinc-800 mt-2 font-semibold">{item.desc}</div>
                              </div>
                            ))}
                          </div>
                          <p className="text-center text-sm text-zinc-800 font-mono font-semibold">
                            Score = E×0.3 + D×0.3 + C×0.2 + S×0.2
                          </p>
                        </div>
                      )}

                      {/* Implementation Roadmap (Premium Feature) */}
                      <ImplementationRoadmap
                        isPaid={isPaidUser}
                        guideAccess={isAdmin || subStatus === 'pro' || subStatus === 'business' ? 'full' : 'none'}
                        dayPass={hasActivePass && !(isAdmin || subStatus === 'pro' || subStatus === 'business')}
                        onUpgrade={() => setView('payments')}
                        analyzedUrl={url}
                        analysisResult={result}
                        displayName={userProfile?.display_name}
                        citationProbability={result.citationProbability}
                        recommendations={result.recommendations}
                      />

                      {/* Advanced Analysis Cards */}
                      <AdvancedAnalysisCards
                        result={result}
                        isPaid={isPaidUser}
                        onUpgrade={() => setView('payments')}
                      />

                      {/* Detailed Criteria */}
                      <div className="bg-white border border-zinc-200 rounded-3xl overflow-hidden shadow-sm">
                        <div className="p-6 border-b border-zinc-100 bg-zinc-50/50">
                          <h3 className="font-bold flex items-center gap-2">
                            <BarChart3 className="w-5 h-5" />
                            AEO Breakdown
                          </h3>
                        </div>
                        <div className="divide-y divide-zinc-100">
                          {/* Dec 28 2026: the same four rows as the Score Formula, out of 100, built
                              by the shared scoreRows (also used by the Shopify app). */}
                          {scoreRows(result).map((row) => (
                            <div key={row.key} className="p-6 flex flex-col md:flex-row md:items-center gap-4">
                              <div className="md:w-1/4">
                                <div className="text-sm font-bold text-zinc-900">{row.label}</div>
                                <div className="text-xs font-semibold text-zinc-800 mt-1">{row.score === null ? 'Not scored' : `${row.score} out of 100`}</div>
                                <div className="flex items-center gap-1 mt-1" aria-hidden>
                                  {[...Array(10)].map((_, i) => (
                                    <div
                                      key={i}
                                      className={`h-1.5 w-full rounded-full ${row.score !== null && i < Math.round(row.score / 10) ? 'bg-zinc-900' : 'bg-zinc-100'}`}
                                    />
                                  ))}
                                </div>
                              </div>
                              <div className="flex-1 text-sm text-zinc-700">
                                {row.notes.length === 0 ? null : row.notes.length === 1 ? row.notes[0] : <ul className="list-disc pl-5 space-y-1">{row.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
                {view === 'checker' && <CheckerExplainer />}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <footer className="border-t border-zinc-200 mt-16">
        <div className="max-w-6xl mx-auto px-6 py-14">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-8">
            {/* Brand */}
            <div className="col-span-2 md:col-span-1">
              <div className="font-black tracking-tight text-lg">AEO Analyzers</div>
              <p className="mt-3 text-sm text-zinc-500 leading-relaxed max-w-xs">
                Be the answer AI gives. We measure how citable your site is across ChatGPT, Claude, Perplexity and Gemini, plus Grok on Pro and Business — and hand you the fixes.
              </p>
            </div>

            {/* Product */}
            <div>
              <div className="text-[10px] font-black text-zinc-400 uppercase tracking-widest mb-3">Product</div>
              <ul className="space-y-2 text-sm">
                <li><button onClick={() => navigateTo('landing')} className="text-zinc-600 hover:text-zinc-900 transition-all">Why AEO?</button></li>
                <li><button onClick={() => navigateTo('analyzer')} className="text-zinc-600 hover:text-zinc-900 transition-all">Analyzer</button></li>
                <li><button onClick={() => navigateTo('sweeps')} className="text-zinc-600 hover:text-zinc-900 transition-all">Citation Sweeps</button></li>
                <li><button onClick={() => navigateTo('history')} className="text-zinc-600 hover:text-zinc-900 transition-all">History</button></li>
                <li><button onClick={() => navigateTo('payments')} className="text-zinc-600 hover:text-zinc-900 transition-all">Pricing</button></li>
              </ul>
            </div>

            {/* Resources */}
            <div>
              <div className="text-[10px] font-black text-zinc-400 uppercase tracking-widest mb-3">Resources</div>
              <ul className="space-y-2 text-sm">
                <li><a href="/blog/" className="text-zinc-600 hover:text-zinc-900 transition-all">Blog</a></li>
                <li><button onClick={() => { setView('guide'); setGuideType('user'); }} className="text-zinc-600 hover:text-zinc-900 transition-all">User Guide</button></li>
                <li><button onClick={() => { setView('guide'); setGuideType('faq'); }} className="text-zinc-600 hover:text-zinc-900 transition-all">FAQ</button></li>
                <li><a href="/press" className="text-zinc-600 hover:text-zinc-900 transition-all">Press</a></li>
              </ul>
            </div>

            {/* Connect */}
            <div>
              <div className="text-[10px] font-black text-zinc-400 uppercase tracking-widest mb-3">Connect</div>
              <ul className="space-y-2 text-sm">
                <li><a href="https://www.linkedin.com/in/lindsayhiebert/" target="_blank" rel="noopener noreferrer" className="text-zinc-600 hover:text-zinc-900 transition-all">LinkedIn</a></li>
                <li><a href="/contact" className="text-zinc-600 hover:text-zinc-900 transition-all">Contact</a></li>
              </ul>
            </div>
          </div>

          <div className="mt-10 pt-6 border-t border-zinc-200">
            <p className="text-[11px] leading-relaxed text-zinc-600 max-w-3xl">
              <span className="font-semibold text-zinc-700">Using AI responsibly in your own company?</span>{' '}
              PIGENAI also builds{' '}
              <a href="https://sanctumshield.com" target="_blank" rel="noopener noreferrer" className="text-zinc-600 hover:text-zinc-900 underline underline-offset-2">SanctumShield</a> (AI governance),{' '}
              <a href="https://academy.sanctumshield.com" target="_blank" rel="noopener noreferrer" className="text-zinc-600 hover:text-zinc-900 underline underline-offset-2">SanctumShield Academy</a> (governance training), and{' '}
              <a href="https://ad-flash.com" target="_blank" rel="noopener noreferrer" className="text-zinc-600 hover:text-zinc-900 underline underline-offset-2">Ad-Flash</a> (AI ad creative).
            </p>
            <p className="mt-2 text-[11px] leading-relaxed text-zinc-600 max-w-3xl">
              Built by PIGENAI LLC, Kansas City, Missouri ·{' '}
              <a href="https://pigenai.com/products/" target="_blank" rel="noopener noreferrer" className="text-zinc-600 hover:text-zinc-900 underline underline-offset-2">See every PIGENAI app</a>
            </p>
          </div>

          <div className="mt-8 pt-6 border-t border-zinc-200 flex flex-col md:flex-row items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-5">
              <button onClick={() => navigateTo('privacy')} className="text-xs text-zinc-600 hover:text-zinc-900 transition-all">Privacy Policy</button>
              <button onClick={() => navigateTo('terms')} className="text-xs text-zinc-600 hover:text-zinc-900 transition-all">Terms of Service</button>
              <a href="/contact" className="text-xs text-zinc-600 hover:text-zinc-900 transition-all">Contact</a>
              <a href="/press" className="text-xs text-zinc-600 hover:text-zinc-900 transition-all">Press</a>
            </div>
            <p className="text-zinc-600 text-xs">
              © 2026 PIGENAI LLC · Kansas City, MO, United States · All rights reserved.
            </p>
          </div>

          {/* Entity disambiguation (WO-DOGFOOD-001): a first-party, verbatim-quotable
              fact so answer engines don't fuse us with similarly named tools. */}
          {/* 1 Nov 2026 ruling: one visible line, at body-text contrast (zinc-700 on white, 10.3:1). */}
          <p className="mt-6 text-sm leading-relaxed text-zinc-700">
            AEO Analyzers (aeoanalyzers.com) is built and solely maintained by Lindsay Hiebert, founder of PIGENAI LLC, and is unaffiliated with any similarly named extension, plugin or tool.
          </p>
        </div>
      </footer>
      </div>
      <ContactModal open={contactOpen} onClose={() => setContactOpen(false)} subject={contactSubject} />
      </ErrorBoundary>
    </HelmetProvider>
  );
}

function NavButton({ active, onClick, icon, label }: { active: boolean, onClick: () => void, icon: React.ReactNode, label: string }) {
  return (
    <button 
      onClick={onClick}
      aria-label={label}
      className={`px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest flex items-center gap-2.5 transition-all duration-300 ${active ? 'bg-zinc-900 text-white shadow-lg shadow-zinc-900/20' : 'text-zinc-700 hover:text-zinc-900 hover:bg-zinc-100'}`}
    >
      <span className={`transition-transform duration-300 ${active ? 'scale-110' : 'group-hover:scale-110'}`}>{icon}</span>
      {label}
    </button>
  );
}

function ScoreCard({ title, result, isWinner }: { title: string, result: AnalysisResult, isWinner: boolean }) {
  return (
    <div className={`p-10 rounded-[2.5rem] border-2 transition-all duration-500 ${isWinner ? 'bg-white border-zinc-900 shadow-2xl scale-[1.02]' : 'bg-zinc-50/50 border-zinc-200 opacity-60 hover:opacity-100'}`}>
      <div className="flex items-center justify-between mb-8">
        <div className="flex flex-col">
          <span className="text-[10px] font-black text-zinc-400 uppercase tracking-[0.2em] mb-1">Entity Analysis</span>
          <h3 className="text-2xl font-black tracking-tight">{title}</h3>
        </div>
        {isWinner && (
          <div className="bg-emerald-500 text-white text-[10px] font-black px-3 py-1.5 rounded-full uppercase tracking-widest flex items-center gap-1.5">
            <CheckCircle2 className="w-3 h-3" />
            Winning
          </div>
        )}
      </div>
      
      <div className="grid grid-cols-2 gap-8 mb-10">
        <div className="space-y-1">
          <div className="text-[10px] font-black text-zinc-400 uppercase tracking-widest">AEO Score</div>
          <div className="flex items-baseline gap-1">
            <span className="text-5xl font-black tracking-tighter">{result.score}</span>
            <span className="text-zinc-300 font-bold">/100</span>
          </div>
        </div>
        <div className="space-y-1">
          <div className="text-[10px] font-black text-zinc-400 uppercase tracking-widest">Citation</div>
          <div className="flex items-baseline gap-1">
            <span className="text-5xl font-black tracking-tighter text-emerald-500">{result.citationProbability}</span>
            <span className="text-emerald-200 font-bold">%</span>
          </div>
        </div>
      </div>

      <div className="space-y-4 pt-8 border-t border-zinc-100">
        {result.criteria.slice(0, 3).map((c, i) => (
          <div key={i} className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">{c.name}</span>
              <span className="text-xs font-black">{c.score}/10</span>
            </div>
            <div className="h-1 w-full bg-zinc-100 rounded-full overflow-hidden">
              <div 
                className={`h-full transition-all duration-1000 ${isWinner ? 'bg-zinc-900' : 'bg-zinc-300'}`}
                style={{ width: `${c.score * 10}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ScoreRatingExplainer({ score, citationProbability }: { score: number; citationProbability: number }) {
  const [open, setOpen] = useState(false);

  const tiers = [
    { range: '0–30', rating: 'Poor', description: 'Not ready to be cited: the structure, schema and facts engines read are largely missing' },
    { range: '31–50', rating: 'Below Average', description: 'Major gaps in the structure, schema and facts engines read before they can use the site as a source' },
    { range: '51–70', rating: 'Okay / Fair', description: 'Foundational elements exist but content lacks the specificity AI needs to cite confidently' },
    { range: '71–85', rating: 'Good', description: 'Strong structure and content; ready to be cited on many relevant questions, with a few gaps left' },
    { range: '86–100', rating: 'Excellent', description: 'Technically ready to be cited; whether engines recommend you is measured by a Citation Sweep' },
  ];

  const activeTierIndex = score <= 30 ? 0 : score <= 50 ? 1 : score <= 70 ? 2 : score <= 85 ? 3 : 4;
  const activeRating = tiers[activeTierIndex].rating;

  return (
    <div className="bg-white border border-zinc-200 rounded-3xl shadow-sm overflow-hidden">
      <button
        onClick={() => setOpen(!open)}
        className="w-full px-8 py-4 flex items-center gap-2 text-sm font-medium text-zinc-500 hover:text-zinc-900 transition-all"
      >
        <Info className="w-4 h-4" />
        What does this score mean?
        <ChevronDown className={`w-4 h-4 ml-auto transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="px-8 pb-8 space-y-4">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-zinc-200">
                <th className="text-left py-2 pr-4 text-xs font-bold uppercase tracking-widest text-zinc-400">Range</th>
                <th className="text-left py-2 pr-4 text-xs font-bold uppercase tracking-widest text-zinc-400">Rating</th>
                <th className="text-left py-2 text-xs font-bold uppercase tracking-widest text-zinc-400">What it means</th>
              </tr>
            </thead>
            <tbody>
              {tiers.map((tier, i) => (
                <tr
                  key={tier.range}
                  className={`border-b border-zinc-100 ${i === activeTierIndex ? 'bg-zinc-900 text-white' : ''}`}
                >
                  <td className={`py-3 pr-4 font-mono text-sm ${i === activeTierIndex ? 'font-bold pl-2' : ''}`}>{tier.range}</td>
                  <td className={`py-3 pr-4 font-bold ${i === activeTierIndex ? '' : ''}`}>{tier.rating}</td>
                  <td className={`py-3 ${i === activeTierIndex ? 'text-zinc-200' : 'text-zinc-500'}`}>{tier.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-sm text-zinc-600">
            Your score of <strong>{score}/100</strong> with <strong>{citationProbability}%</strong> citation readiness — a technical estimate, not a measured citation rate — places you in the <strong>{activeRating}</strong> range.
          </p>
        </div>
      )}
    </div>
  );
}

function CircularProgress({ score, color = "text-zinc-900", size = 128, strokeWidth = 8 }: { score: number, color?: string, size?: number, strokeWidth?: number }) {
  const radius = (size / 2) - strokeWidth;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (circumference * score) / 100;

  return (
    <svg width={size} height={size} className="transform -rotate-90">
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        stroke="currentColor"
        strokeWidth={strokeWidth}
        fill="transparent"
        className="text-zinc-100"
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        stroke="currentColor"
        strokeWidth={strokeWidth}
        fill="transparent"
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        className={`${color} transition-all duration-1000 ease-out`}
      />
    </svg>
  );
}

function ShareResults({ score, citationProbability, isDuel = false }: { score: number, citationProbability: number, isDuel?: boolean }) {
  const [copied, setCopied] = useState(false);
  const shareUrl = "https://aeoanalyzers.com";
  
  const handleCopy = () => {
    navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const shareOnLinkedIn = () => {
    window.open(`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`, '_blank');
  };

  return (
    <motion.div 
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="mt-12 p-8 bg-zinc-50 border border-zinc-200 rounded-[2.5rem] flex flex-col md:flex-row items-center justify-between gap-8"
    >
      <div className="text-center md:text-left">
        <h4 className="text-xl font-black mb-2 tracking-tight">Proud of your score?</h4>
        <p className="text-zinc-500 text-sm">Share your results and help others dominate AI search.</p>
      </div>
      <div className="flex flex-col sm:flex-row items-center gap-4 w-full md:w-auto">
        <button 
          onClick={shareOnLinkedIn}
          className="w-full sm:w-auto px-8 py-4 bg-[#0077b5] text-white rounded-2xl font-black uppercase tracking-widest text-[10px] flex items-center justify-center gap-2.5 hover:scale-105 transition-all shadow-lg shadow-blue-900/20"
        >
          <Linkedin className="w-4 h-4" />
          Share on LinkedIn
        </button>
        <button 
          onClick={handleCopy}
          className="w-full sm:w-auto px-8 py-4 bg-white text-zinc-900 border border-zinc-200 rounded-2xl font-black uppercase tracking-widest text-[10px] flex items-center justify-center gap-2.5 hover:scale-105 transition-all"
        >
          {copied ? <CheckCircle2 className="w-4 h-4 text-emerald-500" /> : <Share2 className="w-4 h-4" />}
          {copied ? 'Link Copied!' : 'Copy Link'}
        </button>
      </div>
    </motion.div>
  );
}
