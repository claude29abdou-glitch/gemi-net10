import db from '../src/lib/db.js';
import { createSessionToken } from '../src/lib/auth.js';

const endpoints = [
  '/api/dashboard',
  '/api/inventory',
  '/api/documents',
  '/api/documents?type=C12',
  '/api/documents?type=journal_c13',
  '/api/equipment',
  '/api/consumables',
  '/api/organization-profile',
  '/api/settings',
  '/api/administration'
];

const adminUser = db.prepare("SELECT * FROM users WHERE username = 'admin'").get();
const token = createSessionToken(adminUser);

console.log('--- Testing API Endpoints ---');
let hasError = false;
for (const ep of endpoints) {
  try {
    const res = await fetch('http://localhost:3005' + ep, {
      headers: { cookie: 'gemi_session=' + token }
    });
    console.log(`${res.status === 200 ? '✅' : '❌'} ${ep} => ${res.status}`);
    if (!res.ok) {
      hasError = true;
      const text = await res.text();
      console.error('Error detail:', text.slice(0, 200));
    }
  } catch (err) {
    hasError = true;
    console.error(`💥 Failed to fetch ${ep}:`, err.message);
  }
}

if (!hasError) {
  console.log('🎉 All endpoints responded with 200 OK!');
}
