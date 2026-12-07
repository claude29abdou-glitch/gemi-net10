'use client'; // Error boundaries must be Client Components

// Replaces the root layout when the layout itself fails: no app styles, fonts or language
// provider here, so the page is self-contained and shows both languages.

const box = {
  maxWidth: 560, margin: '64px auto', padding: 32, borderRadius: 16, background: '#fff',
  border: '1px solid #fecdd3', textAlign: 'center', fontFamily: 'Segoe UI, Tahoma, Arial, sans-serif', color: '#0f172a',
};
const button = {
  marginTop: 24, padding: '10px 20px', borderRadius: 12, border: 0, background: '#0f766e',
  color: '#fff', fontWeight: 800, fontSize: 14, cursor: 'pointer',
};

export default function GlobalError({ error }) {
  const reference = error && typeof error === 'object' && error.digest ? error.digest : '';
  return (
    <html lang="fr">
      <body style={{ margin: 0, background: '#edf2f4' }}>
        <title>LOGECI</title>
        <div style={box}>
          <h1 style={{ fontSize: 20, margin: 0 }}>LOGECI n’a pas pu démarrer cette page</h1>
          <p style={{ fontSize: 14, color: '#405168' }}>Vos données enregistrées ne sont pas touchées. Rechargez la page ; si le problème persiste, contactez l’administrateur.</p>
          <h1 dir="rtl" style={{ fontSize: 20, margin: '24px 0 0' }}>تعذر على البرنامج عرض هذه الصفحة</h1>
          <p dir="rtl" style={{ fontSize: 14, color: '#405168' }}>بياناتك المحفوظة لم تتأثر. أعد تحميل الصفحة، وإن تكرر المشكل اتصل بالمسؤول.</p>
          {reference && <p style={{ fontSize: 12, color: '#526277' }}>Référence / المرجع : <code>{reference}</code></p>}
          {/* A full reload also recovers from a rebuilt server (stale script files). */}
          <button type="button" style={button} onClick={() => window.location.reload()}>Recharger · إعادة التحميل</button>
        </div>
      </body>
    </html>
  );
}
