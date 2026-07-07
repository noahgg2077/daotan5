import { useState, useEffect } from 'react';
import RosterPage from './pages/RosterPage.jsx';

const PAGES = { '#/': ['名冊', RosterPage] };
// Task 9 加 '#/templates'，Task 10 加 '#/print'，Task 12 加 '#/settings'

export default function App() {
  const [hash, setHash] = useState(location.hash || '#/');
  useEffect(() => {
    const fn = () => setHash(location.hash || '#/');
    window.addEventListener('hashchange', fn);
    return () => window.removeEventListener('hashchange', fn);
  }, []);
  const Page = (PAGES[hash] ?? PAGES['#/'])[1];
  return (
    <>
      <nav>
        <strong style={{ color: '#fff', marginRight: 8 }}>玄法道壇 5.0</strong>
        {Object.entries(PAGES).map(([h, [label]]) => (
          <a key={h} href={h} className={h === hash ? 'active' : ''}>{label}</a>
        ))}
      </nav>
      <main><Page /></main>
    </>
  );
}
