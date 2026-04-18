// ── Spioniro Platform – Runtime Environment Config ──
// This file is served statically. The SUPABASE_ANON_KEY is safe to expose
// (it is a public key with RLS enforced in Supabase).
// NEVER put service_role or secret keys here.
//
// For CI/CD, use environment variables (SUPABASE_URL, SUPABASE_ANON_KEY).
// A build step or Netlify snippet can inject them at deploy time.

window.ENV = {
  SUPABASE_URL: "https://jdwpffuiyasmkslwzpky.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Impkd3BmZnVpeWFzbWtzbHd6cGt5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTUyMTY1NTMsImV4cCI6MjA3MDc5MjU1M30.7vALPHpc-pOZ1XAaqwV5fyrA5tbFSWO_BgA2F_9yP6k"
};
