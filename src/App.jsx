import { useState, useEffect } from 'react';
import RosterPage from './pages/RosterPage.jsx';
import TemplatesPage from './pages/TemplatesPage.jsx';
import PrintPage from './pages/PrintPage.jsx';
import SettingsPage from './pages/SettingsPage.jsx';

const PAGES = {
  '#/': ['名冊', RosterPage],
  '#/templates': ['疏文模板', TemplatesPage],
  '#/print': ['套印', PrintPage],
  '#/settings': ['設定', SettingsPage],
};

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
