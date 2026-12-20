import bcrypt from 'bcryptjs';

const SALT_ROUNDS = 10;

// Atrapa hasha bcrypt używana przy logowaniu nieistniejącego użytkownika,
// aby czas weryfikacji nie zdradzał istnienia konta.
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('__dummy_password_for_timing_safety__', SALT_ROUNDS);

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, SALT_ROUNDS);
}

export async function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  return bcrypt.compare(password, passwordHash);
}

export async function verifyDummyPassword(password: string): Promise<void> {
  await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
}