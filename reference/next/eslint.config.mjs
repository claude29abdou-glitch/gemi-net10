import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';

const eslintConfig = defineConfig([
  ...nextVitals,
  globalIgnores([
    // Default ignores of eslint-config-next
    '.next/**',
    'out/**',
    'build/**',
    'next-env.d.ts',
    // Generated / third-party / non-application folders
    'dist/**',
    'tmp/**',
    'scratch/**',
    'dotnet/**',
    'artifacts/**',
    'public/**',
    'installer/**',
    '.launcher/**',
    'launcher/**',
  ]),
  {
    files: ['**/*.{js,jsx,mjs,ts,tsx,mts,cts}'],
    rules: {
      // The pages load their data with `useEffect(() => { load(); }, [...])`, which this
      // React Compiler guideline reports. It is a performance guideline, not a bug: keep it
      // visible as a warning while the pages are progressively moved to other patterns.
      'react-hooks/set-state-in-effect': 'warn',
    },
  },
]);

export default eslintConfig;
