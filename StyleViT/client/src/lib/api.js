import { supabase } from "./supabase.js";

export const API_URL = import.meta.env.VITE_API_URL ?? "http://127.0.0.1:8000";

export async function apiFetch(path, options = {}) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const headers = new Headers(options.headers);
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  return fetch(`${API_URL}${path}`, { ...options, headers });
}