export const THEME_KEY='rebur.theme';

/** Runs before first paint, so every page (app, admin, local gate, error screen) opens in the right theme. */
export const THEME_BOOT_SCRIPT=`(function(){var m=window.matchMedia('(prefers-color-scheme: dark)');function a(){var t;try{t=localStorage.getItem('${THEME_KEY}')}catch(e){}var v=t==='light'||t==='dark'?t:(m.matches?'dark':'light');document.documentElement.dataset.theme=v;var c=document.querySelector('meta[name="theme-color"]');if(c)c.setAttribute('content',v==='dark'?'#181818':'#ffffff')}a();m.addEventListener('change',a)})()`;

export function readStoredTheme():'system'|'light'|'dark'{
  try{const value=localStorage.getItem(THEME_KEY);return value==='light'||value==='dark'?value:'system';}catch{return 'system';}
}

export function storeTheme(theme:'system'|'light'|'dark'){
  try{if(theme==='system')localStorage.removeItem(THEME_KEY);else localStorage.setItem(THEME_KEY,theme);}catch{/* storage can be unavailable */}
}
