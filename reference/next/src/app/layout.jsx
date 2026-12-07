import './globals.css';
import Navbar from '@/components/Navbar';
import LanguageProvider from '@/components/LanguageProvider';
import AppFooter from '@/components/AppFooter';
import ConfirmProvider from '@/components/ConfirmProvider';
import ServerAvailability from '@/components/ServerAvailability';

export const metadata = {
  title: 'LOGECI - Logiciel de Gestion des Équipements et Consommables Informatiques',
  description: 'LOGECI - برمجية تسيير تجهيزات ومستهلكات الإعلام الآلي | La gestion intelligente de votre parc et consommables IT.',
  icons: { icon: '/gemi-icon-32.png', apple: '/gemi-icon-180.png' },
};

export default function RootLayout({ children }) {
  return (
    <html lang="fr" dir="ltr" suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content="#102d35" />
        <link rel="preload" href="/fonts/SLXVc1nY6HkvangtZmpQdkhzfH5lkSscQyyS4J0.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/fonts/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa1ZL7.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
      </head>
      <body className="text-slate-900 antialiased min-h-screen flex flex-col" suppressHydrationWarning>
        <LanguageProvider>
          <ServerAvailability />
          <ConfirmProvider>
            <Navbar />
            <main className="flex-1 w-full px-6 xl:px-8 py-6">
              {children}
            </main>
            <AppFooter />
          </ConfirmProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
