const path = require('node:path');

try {
  const Database = require(path.join(__dirname, 'app', 'node_modules', 'better-sqlite3'));
  const database = new Database(process.argv[2], { readonly: true, fileMustExist: true });
  try {
    const admin = database.prepare("SELECT password_hash, must_change_password FROM users WHERE username = 'admin' AND role = 'ADMIN' AND is_active = 1").get();
    if (!admin?.password_hash || admin.must_change_password) process.exitCode = 2;
  } finally {
    database.close();
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
