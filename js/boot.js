// Starts the app: bring over data saved at the old address, ask for the passcode if the app lock is on,
// then load the app itself. app.js and everything it imports can then read the saved data straight away.
import * as store from './store.js';
import { bringOver } from './move.js';
import { askPasscode, autoLock } from './lock.js';

if (await bringOver()) store.load();
if (store.isLocked()) await askPasscode();
await import('./app.js');
autoLock();
store.askToKeep();
