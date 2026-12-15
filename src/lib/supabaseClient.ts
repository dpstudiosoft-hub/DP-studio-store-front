import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';

export interface AppAuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  emailVerified: boolean;
  accessToken?: string;
  isMock?: boolean;
  getIdToken: () => Promise<string>;
}

const metaEnv =
  typeof import.meta !== 'undefined'
    ? ((import.meta as { env?: Record<string, unknown> }).env ?? {})
    : {};

const supabaseUrl = typeof metaEnv.VITE_SUPABASE_URL === 'string' ? metaEnv.VITE_SUPABASE_URL.trim() : '';
const supabaseAnonKey =
  typeof metaEnv.VITE_SUPABASE_ANON_KEY === 'string' ? metaEnv.VITE_SUPABASE_ANON_KEY.trim() : '';

export function isSupabaseConfigured(): boolean {
  return Boolean(
    supabaseUrl &&
      supabaseAnonKey &&
      supabaseUrl.startsWith('http') &&
      !supabaseUrl.includes('<YOUR-PROJECT-REF>')
  );
}

export let supabase: SupabaseClient | null = isSupabaseConfigured()
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export function setTestSupabaseClient(client: SupabaseClient | null): void {
  const isBrowserRuntime = typeof window !== 'undefined';
  const isViteProd = Boolean(metaEnv.PROD === true || metaEnv.VITE_ENVIRONMENT === 'production');
  const nodeEnv =
    typeof process !== 'undefined' && process.env
      ? {
          NODE_ENV: process.env.NODE_ENV,
          ENVIRONMENT: process.env.ENVIRONMENT,
          NODE_TEST_CONTEXT: process.env.NODE_TEST_CONTEXT,
        }
      : null;
  const isNodeTest =
    Boolean(nodeEnv) &&
    nodeEnv?.ENVIRONMENT !== 'production' &&
    nodeEnv?.NODE_ENV !== 'production' &&
    (nodeEnv?.NODE_ENV === 'test' ||
      Boolean(nodeEnv?.NODE_TEST_CONTEXT) ||
      (typeof process !== 'undefined' &&
        (process.execArgv.some((arg) => arg.includes('test')) ||
          process.argv.some((arg) => arg === '--test' || arg.includes('.test.')))));

  if (isBrowserRuntime || isViteProd || !isNodeTest) {
    throw new Error('setTestSupabaseClient is restricted to Node.js test environments.');
  }
  supabase = client;
}

export function toAppAuthUser(user: User, accessToken?: string): AppAuthUser {
  const meta = (user.user_metadata || {}) as Record<string, unknown>;
  const displayName =
    typeof meta.full_name === 'string'
      ? meta.full_name
      : typeof meta.name === 'string'
        ? meta.name
        : user.email?.split('@')[0] || null;
  const photoURL = typeof meta.avatar_url === 'string' ? meta.avatar_url : null;

  return {
    uid: user.id,
    email: user.email ?? null,
    displayName,
    photoURL,
    emailVerified: Boolean(user.email_confirmed_at),
    accessToken,
    isMock: false,
    getIdToken: async () => {
      if (!supabase) return accessToken || '';
      const { data } = await supabase.auth.getSession();
      return data.session?.access_token || accessToken || '';
    },
  };
}

export async function signInWithSupabaseGoogle(redirectPath = '/'): Promise<void> {
  if (!supabase) {
    throw new Error('Supabase Auth is not configured in this environment.');
  }
  const cleanPath = redirectPath.startsWith('/') ? redirectPath : `/${redirectPath}`;
  const redirectTo =
    typeof window !== 'undefined' ? `${window.location.origin}${cleanPath}` : undefined;

  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: redirectTo ? { redirectTo } : undefined,
  });
  if (error) throw new Error(error.message);
}

export async function signInWithSupabaseEmailPassword(
  email: string,
  password: string
): Promise<AppAuthUser> {
  if (!supabase) {
    throw new Error('Supabase Auth is not configured in this environment.');
  }
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error) throw new Error(error.message);
  if (!data.user) throw new Error('Authentication succeeded without a user record.');
  return toAppAuthUser(data.user, data.session?.access_token);
}

export async function signUpWithSupabaseEmailPassword(
  email: string,
  password: string,
  fullName?: string
): Promise<{ needsEmailConfirmation: boolean; user: AppAuthUser | null }> {
  if (!supabase) {
    throw new Error('Supabase Auth is not configured in this environment.');
  }
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: fullName?.trim()
      ? {
          data: {
            full_name: fullName.trim().slice(0, 120),
          },
        }
      : undefined,
  });
  if (error) throw new Error(error.message);
  return {
    needsEmailConfirmation: !data.session,
    user: data.user ? toAppAuthUser(data.user, data.session?.access_token) : null,
  };
}

export async function signOutSupabase(): Promise<void> {
  if (!supabase) return;
  await supabase.auth.signOut();
}
