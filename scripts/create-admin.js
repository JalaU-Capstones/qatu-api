import { createClient } from '@supabase/supabase-js';

/**
 * One-time production admin bootstrap
 * Reads secrets from the environment. Does not print them
 *
 * Required: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ADMIN_EMAIL, ADMIN_PASSWORD
 * Optional: ADMIN_USERNAME (default admin), ADMIN_FULL_NAME (default Qatu Admin)
 *
 * Run only after migrations and the roles seeder. The Development Supabase
 * project must not be used for this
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

const profile = await supabase.from('profiles').upsert(
  {
    id: userId,
    username,
    full_name: fullName,
    email,
  },
  { onConflict: 'id' }
);
if (profile.error) {
  console.error('Could not save the admin profile');
  process.exit(1);
}

const roles = await supabase.from('roles').select('id, name').in('name', ['admin', 'buyer']);
if (roles.error || !roles.data?.some((role) => role.name === 'admin')) {
  console.error('Admin role is missing. Seed roles before creating the admin.');
  process.exit(1);
}

const links = roles.data.map((role) => ({
  profile_id: userId,
  role_id: role.id,
}));
const linked = await supabase.from('user_roles').upsert(links, {
  onConflict: 'profile_id,role_id',
});
if (linked.error) {
  console.error('Could not assign the admin role');
  process.exit(1);
}

console.log('Admin role assigned');
