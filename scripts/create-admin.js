import { createClient } from '@supabase/supabase-js';

/**
 * One-time production admin bootstrap
 * Reads secrets from the environment. Does not print them
 *
 * Required: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ADMIN_EMAIL, ADMIN_PASSWORD
 * Optional: ADMIN_USERNAME (default admin), ADMIN_FULL_NAME (default Qatu Admin)
 *
 * Run only after migrations, including bootstrap_platform_admin.
 * The Development Supabase project must not be used for this.
 * Re-running with the same email adds the admin role and does not
 * change the password.
 */

function required(name, value) {
  if (!value) {
    console.error(`${name} is required`);
    process.exit(1);
  }
  return value;
}

const supabaseUrl = required('SUPABASE_URL', process.env.SUPABASE_URL);
const serviceRoleKey = required('SUPABASE_SERVICE_ROLE_KEY', process.env.SUPABASE_SERVICE_ROLE_KEY);
const email = required('ADMIN_EMAIL', process.env.ADMIN_EMAIL);
const password = required('ADMIN_PASSWORD', process.env.ADMIN_PASSWORD);
const username = process.env.ADMIN_USERNAME || 'admin';
const fullName = process.env.ADMIN_FULL_NAME || 'Qatu Admin';

if (password.length < 8) {
  console.error('ADMIN_PASSWORD must be at least 8 characters');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});

const created = await supabase.auth.admin.createUser({
  email,
  password,
  email_confirm: true,
  user_metadata: {
    username,
    full_name: fullName,
  },
});

let userId = created.data?.user?.id;
if (created.error) {
  const alreadyExists = /already|registered|exists/i.test(created.error.message || '');
  if (!alreadyExists) {
    console.error('Could not create the auth user');
    process.exit(1);
  }
  const listed = await supabase.auth.admin.listUsers({ page: 1, perPage: 200 });
  const existing = listed.data?.users?.find((user) => user.email === email);
  if (listed.error || !existing) {
    console.error('Auth user already exists but could not be loaded');
    process.exit(1);
  }
  userId = existing.id;
  console.log('Auth user already exists');
} else {
  console.log('Auth user created');
}

const assigned = await supabase.rpc('bootstrap_platform_admin', {
  target_user_id: userId,
  target_username: username,
  target_full_name: fullName,
  target_email: email,
});
if (assigned.error) {
  const code = assigned.error.code || 'error';
  console.error(`Could not assign the admin role (${code})`);
  if (code === 'PGRST202') {
    console.error('Apply migrations before creating the admin.');
  }
  process.exit(1);
}

console.log('Admin role assigned');
