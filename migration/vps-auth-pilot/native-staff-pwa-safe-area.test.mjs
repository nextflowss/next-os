import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const source=path=>readFile(new URL(path,import.meta.url),'utf8');

test('the native staff shell explicitly enables cutout insets without marking public or portal shells',async()=>{
 const [staff,legacy,portal,entry]=await Promise.all(['./original-ui/index.html','../../index.html',
  './react/index.html','./original-ui/entry.jsx'].map(source));
 assert.match(staff,/<html\b[^>]*data-nextos-native-staff/);
 assert.match(staff,/<meta name="viewport" content="[^"]*viewport-fit=cover/);
 assert.match(staff,/<link rel="manifest" href="\/nextos-ui\/manifest\.webmanifest"/);
 for(const other of [legacy,portal])assert.doesNotMatch(other,/data-nextos-native-staff/);
 assert.doesNotMatch(entry,/serviceWorker\.register/);
});

test('native notification controls respect top, bottom and side insets with a nonzero toast fallback',async()=>{
 const [css,bell,app]=await Promise.all(['../../src/index.css','../../src/components/os/NotificationBell.jsx',
  '../../src/App.jsx'].map(source));
 const scoped='html[data-nextos-native-staff] body:has(.os-app-shell)';
 assert.ok(css.includes(scoped+' {'));
 for(const side of ['top','bottom','left','right'])assert.ok(css.includes(
  '--os-native-safe-'+side+': env(safe-area-inset-'+side+', 0px)'));
 assert.ok(css.includes('--os-mobile-topbar-offset: calc(4.25rem + var(--os-native-safe-top))'));
 assert.ok(css.includes(scoped+' .os-mobile-notification-panel'));
 assert.ok(css.includes(scoped+' .os-mobile-notification-scroll'));
 assert.ok(css.includes('left: calc(0.75rem + var(--os-native-safe-left))'));
 assert.ok(css.includes('right: calc(0.75rem + var(--os-native-safe-right))'));
 assert.ok(css.includes('var(--os-native-safe-bottom) - 5rem'));
 assert.match(bell,/mobile \? "os-mobile-notification-panel/);
 assert.match(bell,/mobile \? "os-mobile-notification-scroll/);
 assert.match(css,/top: max\(64px, calc\(var\(--os-native-safe-top, env\(safe-area-inset-top, 0px\)\) \+ 16px\)\)/);
 assert.match(app,/mobileOffset=\{\{ top: "max\(64px, calc\(16px \+ env\(safe-area-inset-top, 0px\)\)\)"/);
});
