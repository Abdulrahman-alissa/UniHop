import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CheckCircle2, XCircle, Loader2 } from "lucide-react";
import { api } from "../lib/api";
import { Button } from "../components/Button";

// Opened from the link in the verification e-mail: /verify-email?token=...
export default function VerifyEmail() {
  const [params] = useSearchParams();
  const token = params.get("token");
  const [state, setState] = useState(token ? "loading" : "error");
  const [message, setMessage] = useState(token ? "" : "This verification link is incomplete.");
  const started = useRef(false); // React StrictMode runs effects twice; the token is single-use

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    api.post("/auth/verify-email", { token })
      .then(() => setState("done"))
      .catch((e) => { setMessage(e.message); setState("error"); });
  }, [token]);

  return (
    <div className="mx-auto mt-10 max-w-md rounded-3xl border border-border bg-card p-8 text-center shadow-sm">
      {state === "loading" && (<>
        <Loader2 className="mx-auto h-10 w-10 animate-spin text-accent" aria-hidden="true" />
        <h1 className="mt-4 font-display text-2xl font-extrabold">Verifying your email…</h1>
      </>)}
      {state === "done" && (<>
        <CheckCircle2 className="mx-auto h-10 w-10 text-success" aria-hidden="true" />
        <h1 className="mt-4 font-display text-2xl font-extrabold">Email verified</h1>
        <p className="mt-2 text-muted-foreground">Your account is active. You can sign in now.</p>
        <Link to="/login" className="mt-6 inline-block"><Button variant="accent">Sign in</Button></Link>
      </>)}
      {state === "error" && (<>
        <XCircle className="mx-auto h-10 w-10 text-destructive" aria-hidden="true" />
        <h1 className="mt-4 font-display text-2xl font-extrabold">Couldn't verify</h1>
        <p className="mt-2 text-muted-foreground">{message}</p>
        <p className="mt-2 text-sm text-muted-foreground">Sign in with your email and password to get a new link.</p>
        <Link to="/login" className="mt-6 inline-block"><Button variant="outline">Go to sign in</Button></Link>
      </>)}
    </div>
  );
}
