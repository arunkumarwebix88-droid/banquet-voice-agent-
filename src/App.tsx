import React, { useEffect, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { FirebaseProvider, useFirebase } from './components/FirebaseContext.tsx';
import { CustomerVoiceAgent } from './components/CustomerVoiceAgent.tsx';
import { AdminCRM } from './components/AdminCRM.tsx';

function BanquetShell() {
  const { snapshot } = useFirebase();
  const [view, setView] = useState<'voice' | 'admin'>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('view') === 'admin' ? 'admin' : 'voice';
  });

  useEffect(() => {
    const onPop = () => {
      const params = new URLSearchParams(window.location.search);
      setView(params.get('view') === 'admin' ? 'admin' : 'voice');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = (next: 'voice' | 'admin', hash?: string) => {
    const url = new URL(window.location.href);
    if (next === 'admin') {
      url.searchParams.set('view', 'admin');
    } else {
      url.searchParams.delete('view');
    }
    window.history.pushState({}, '', url.toString());
    setView(next);
    if (hash) {
      setTimeout(() => {
        document.getElementById(hash)?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Clean 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200 px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            navigate('voice');
          }}
          className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-blue-950 whitespace-nowrap shrink-0"
        >
          {snapshot.hallProfile.name}
        </a>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          <a
            href="#voice"
            onClick={(e) => {
              e.preventDefault();
              navigate('voice');
            }}
            className={`hover:text-blue-900 transition-colors whitespace-nowrap shrink-0 ${
              view === 'voice' ? 'text-blue-900 underline underline-offset-8' : ''
            }`}
          >
            Voice Executive
          </a>
          <a
            href="#packages"
            onClick={(e) => {
              e.preventDefault();
              navigate('voice', 'packages');
            }}
            className="hover:text-blue-900 transition-colors whitespace-nowrap shrink-0"
          >
            Packages
          </a>
          <a
            href="#gallery"
            onClick={(e) => {
              e.preventDefault();
              navigate('voice', 'gallery');
            }}
            className="hover:text-blue-900 transition-colors whitespace-nowrap shrink-0"
          >
            Gallery
          </a>
          <a
            href="/api/brochures/all-packages"
            target="_blank"
            rel="noreferrer"
            className="hover:text-blue-900 transition-colors whitespace-nowrap shrink-0"
          >
            Brochure PDF
          </a>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => navigate(view === 'admin' ? 'voice' : 'admin')}
            className="px-4 py-2 text-xs font-semibold text-white bg-blue-900 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {view === 'admin' ? 'Customer Voice' : 'Admin CRM'}
          </button>
        </div>
      </header>

      <main className="flex-1">
        {view === 'admin' ? <AdminCRM /> : <CustomerVoiceAgent />}
      </main>

      {view === 'voice' && (
        <footer className="bg-white border-t border-slate-200 px-4 sm:px-6 lg:px-8 py-6">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
            <span>
              {snapshot.hallProfile.name} · {snapshot.hallProfile.address}, {snapshot.hallProfile.city}
            </span>
            <span className="tabular-nums">
              {snapshot.hallProfile.phone} · {snapshot.hallProfile.email}
            </span>
          </div>
        </footer>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <FirebaseProvider>
        <BanquetShell />
      </FirebaseProvider>
    </ErrorBoundary>
  );
}
