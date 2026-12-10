import { supabase } from './supabase';

export async function patientHeaders() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Sign in again to update your queue.');
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` };
}
