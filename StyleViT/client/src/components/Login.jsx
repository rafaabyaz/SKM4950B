import { useState } from "react";
import { supabase } from "../lib/supabase.js";

function Login() {
  const [mode, setMode] = useState("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const isSignUp = mode === "signup";

  async function handleSubmit(event) {
    event.preventDefault();
    setIsSubmitting(true);
    setError("");
    setNotice("");

    try {
      if (isSignUp) {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email,
          password,
        });
        if (signUpError) throw signUpError;
        if (!data.session) {
          setNotice("Check your email to confirm your account, then sign in.");
          setMode("signin");
        }
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (signInError) throw signInError;
      }
    } catch (authError) {
      setError(authError.message);
    } finally {
      setIsSubmitting(false);
    }
  }

  function switchMode() {
    setMode(isSignUp ? "signin" : "signup");
    setError("");
    setNotice("");
  }

  return (
    <main className="login-shell">
      <section aria-labelledby="login-title" className="login-card">
        <p className="login-label">STYLEVIT</p>
        <h1 id="login-title">{isSignUp ? "Create account" : "Sign in"}</h1>
        <p className="login-subtitle">
          {isSignUp
            ? "Create an account to start building your digital wardrobe."
            : "Sign in to access your wardrobe and outfit recommendations."}
        </p>

        <form className="login-form" onSubmit={handleSubmit}>
          <label>
            <span>EMAIL</span>
            <input
              autoComplete="email"
              onChange={(event) => setEmail(event.target.value)}
              required
              type="email"
              value={email}
            />
          </label>
          <label>
            <span>PASSWORD</span>
            <input
              autoComplete={isSignUp ? "new-password" : "current-password"}
              minLength={6}
              onChange={(event) => setPassword(event.target.value)}
              required
              type="password"
              value={password}
            />
          </label>

          {error && (
            <p className="login-error" role="alert">
              {error}
            </p>
          )}
          {notice && (
            <p className="login-notice" role="status">
              {notice}
            </p>
          )}

          <button className="black-button" disabled={isSubmitting} type="submit">
            {isSubmitting ? "PLEASE WAIT..." : isSignUp ? "CREATE ACCOUNT" : "SIGN IN"}
          </button>
        </form>

        <button className="login-switch" onClick={switchMode} type="button">
          {isSignUp
            ? "Already have an account? Sign in"
            : "New here? Create an account"}
        </button>
      </section>
    </main>
  );
}

export default Login;