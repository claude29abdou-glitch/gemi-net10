/** @type {import('next').NextConfig} */
const nextConfig = {
  // Required by scripts/build-offline-installer.ps1 (.next/standalone/server.js).
  output: 'standalone',
  serverExternalPackages: ['better-sqlite3', 'mssql', 'tedious'],
  // The installed app lives in Program Files (read-only for users): no image-optimisation
  // cache may be written under .next/cache. Images are small local logos anyway.
  images: { unoptimized: true },
};

export default nextConfig;
