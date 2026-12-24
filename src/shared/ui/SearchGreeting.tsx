import {useEffect, useState} from 'react';

export function SearchGreeting({name}: {name?: string}) {
  const [hour, setHour] = useState(12);
  useEffect(() => {
    const refresh = () => setHour(new Date().getHours());
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  const greeting = hour >= 5 && hour < 12 ? 'Good morning' : hour >= 12 && hour < 18 ? 'Good afternoon' : 'Good evening';
  const displayName = name?.trim();
  return <h1 className={displayName ? 'search-greeting search-greeting--named' : 'search-greeting'}>{greeting}{displayName ? `, ${displayName}` : ''}</h1>;
}
