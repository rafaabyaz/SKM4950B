import { useEffect, useState } from "react";
import Login from "./components/Login.jsx";
import Wardrobe from "./components/Wardrobe.jsx";
import { isAuthConfigured, supabase } from "./lib/supabase.js";

function App() {
  const [session, setSession] = useState(null);
  const [isCheckingSession, setIsCheckingSession] = useState(isAuthConfigured);

  useEffect(() => {
    if (!isAuthConfigured) return undefined;

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setIsCheckingSession(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => setSession(nextSession),
    );
    return () => listener.subscription.unsubscribe();
  }, []);

  if (!isAuthConfigured) {
    return (
      <main className="login-shell">
        <section className="login-card">
          <h1>Auth not configured</h1>
          <p className="login-subtitle">
            Copy <code>client/.env.example</code> to <code>client/.env</code> and set
            VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, then restart the dev server.
          </p>
        </section>
      </main>
    );
  }

  if (isCheckingSession) return null;
  if (!session) return <Login />;

  return <Wardrobe onSignOut={() => supabase.auth.signOut()} />;
}

export default App;